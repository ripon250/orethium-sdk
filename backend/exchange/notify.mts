import type {Credit,Orethium} from '../sdk/index.mjs';
interface Merchant {network:string;recipient:string;symbols:string[];local:{publicKey:string;privateKey:string};remote:string}
interface Packet {channel:string;nonce:string;timestamp:number;event:Credit;signature:string}
// Loopback only. Delivery is at least once. An accepted event and a duplicate
// share one durable inbox entry. No invoice settlement or spend is automatic.
import {DatabaseSync} from 'node:sqlite';
import {randomBytes,createHash} from 'node:crypto';
import {createServer,request} from 'node:http';
import {setTimeout as pause} from 'node:timers/promises';
import {lstatSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {addressFromPublicKey,keyVersion,validAddress} from '../ledger/signatures.mjs';
import {envelopeSigner,HybridVerifier,FAST,signatureSize,parseEnvelope} from '../ledger/envelope.mjs';
import {canonical,check} from '../network/protocol.mjs';

const maxBytes=60_000;
const hex=(x:unknown)=>typeof x==='string' && /^[0-9a-f]{64}$/.test(x);
const positive=(n:unknown):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>0;
const validPort=(n:number)=>positive(n)&&n<65536;
const exact=(value:object,keys:readonly string[])=>check(value && Object.getPrototypeOf(value)===Object.prototype &&
  Object.keys(value).length===keys.length && keys.every(k=>Object.hasOwn(value,k)), 'Unexpected webhook fields');
const validSymbol=(s:unknown)=>typeof s==='string' && /^[A-Z][A-Z0-9]{1,11}$/.test(s);
const path='/oth/events';
const json='application/json';
const digest=(value:unknown)=>createHash('sha3-256').update(canonical(value)).digest('hex');
const bytes=(kind:string,value:unknown)=>Buffer.from('OTH/webhook/v1/'+kind+'\0'+canonical(value));
const fields=['eventId','txId','index','height','blockHash','from','operator','to','amount','assetId','symbol','kind','memo'];
const eventTypes=new Set(['transfer','relay','multiTransfer','sendName','requestPay','sendToken','transferFromToken']);

function settings(config:Merchant,inbox:boolean) {
  const {network,recipient,symbols,local,remote}=config;
  check(hex(network)&&validAddress(recipient),'Expected pinned network and valid merchant address');
  check(Array.isArray(symbols)&&symbols.length>0&&symbols.length<=256&&[...symbols].every(validSymbol)&&
    new Set(symbols).size===symbols.length, 'Expected distinct deposit symbols');
  check(local?.publicKey!==remote && [local?.publicKey,remote].every(key=>
    typeof key==='string' && keyVersion(key)===FAST && addressFromPublicKey(key)!==recipient),
    'Use two distinct dedicated suite 04 webhook keys separate from the merchant address');
  // Require separate authorities for delivery and acknowledgement.
  const components=(key:string)=>parseEnvelope(Buffer.from(key,'base64'),'publicKey',FAST).parts;
  const peer=components(remote);
  check(components(local.publicKey).every((part,i)=>!Buffer.from(part).equals(peer[i])),
    'Webhook identities must use independent key components');
  const signer=envelopeSigner(FAST,local.publicKey,local.privateKey);
  const verifier=new HybridVerifier(Buffer.from(remote,'base64'));
  const [sender,receiver]=inbox?[remote,local.publicKey]:[local.publicKey,remote];
  const policy={format:'OTH-MERCHANT-1',network,recipient,symbols:[...symbols].sort(),sender,receiver};
  const channel=digest(policy);
  return {policy,channel,signer,verifier};
}

function validateEvent(value:Credit,policy:ReturnType<typeof settings>["policy"]) {
  exact(value,fields);
  const {network,symbols,recipient}=policy;
  const {eventId,txId,index,height,blockHash,from,operator,to,amount,assetId,symbol,kind,memo}=value;
  check(typeof txId==='string' && /^[A-F0-9]{64}$/.test(txId) && Number.isSafeInteger(index) && index>=0 && index<2048 &&
    eventId===network+':'+txId+':'+index && positive(height) && hex(blockHash) && validAddress(from) &&
    validAddress(operator) && to===recipient && from!==recipient && operator!==recipient &&
    positive(amount) && symbols.includes(symbol) && assetId==='orethium:'+network+':'+symbol &&
    eventTypes.has(kind) && (['sendToken','transferFromToken'].includes(kind)?symbol!=='OTH':symbol==='OTH') &&
    (index===0 || kind==='multiTransfer') && typeof memo==='string' && memo.length<=120,'Invalid merchant credit');
}

function signatureBytes(signature:string) {
  check(typeof signature==='string' && signature.length===Math.ceil(signatureSize(FAST)/3)*4,'Expected suite 04 webhook signature');
  const data=Buffer.from(signature,'base64');
  check(signature===data.toString('base64'),'Invalid webhook signature');
  return data;
}
async function authenticate(verifier:HybridVerifier,kind:string,value:object,signature:string) {
  check(await verifier.verifyAsync(bytes(kind,value),signatureBytes(signature)),
    'Invalid webhook signature');
}

// Files are operator-selected inside a private directory. Never replace an
// existing DB or silently initialize an unrelated file.
function openStorage(file:string,channel:string) {
  const filename=resolve(file);
  check(filename.endsWith('.sqlite'),'Use a separate .sqlite file');
  const meta=lstatSync(filename,{throwIfNoEntry:false});
  if(meta)check(meta.isFile(),'Use a regular SQLite file');
  else writeFileSync(filename,'',{flag:'wx',mode:0o600});
  const db=new DatabaseSync(filename);
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=2500; PRAGMA synchronous=FULL;');
    if(!meta) {
      db.exec(`BEGIN IMMEDIATE;
        CREATE TABLE webhook(channel TEXT PRIMARY KEY) STRICT;
        CREATE TABLE inbox(seq INTEGER PRIMARY KEY,eventId TEXT UNIQUE NOT NULL,
          event TEXT NOT NULL, receivedAt INTEGER NOT NULL, proof TEXT NOT NULL) STRICT;`);
      db.prepare('INSERT INTO webhook VALUES (?)').run(channel);
      db.exec('COMMIT');
    }
    check(db.prepare('PRAGMA quick_check').get()?.quick_check==='ok' &&
      db.prepare('SELECT channel FROM webhook').get()?.channel===channel,'Wrong or damaged merchant inbox');
    return db;
  } catch(error) { db.close(); throw error; }
}

export function openMerchantInbox({file,...config}:Merchant & {file:string}) {
  const {policy,channel,signer,verifier}=settings(config,true);
  const db=openStorage(file,channel);
  const insert=db.prepare('INSERT INTO inbox(eventId,event,receivedAt,proof) VALUES (?,?,?,?) ON CONFLICT(eventId) DO NOTHING');
  const columns='SELECT seq,eventId,event,receivedAt,proof FROM inbox';
  const existing=db.prepare(columns+' WHERE eventId=?');
  const select=db.prepare(columns+' WHERE seq>? ORDER BY seq LIMIT ?');
  /** @param {Record<string,import('node:sqlite').SQLOutputValue>} row */
  function checkedDelivery(row:Record<string,import('node:sqlite').SQLOutputValue>) {
    const {seq,eventId,event,receivedAt,proof}=row;
    // The delivery timestamp controls admission only. A stored receipt should
    // remain verifiable long after its original live delivery window.
    try {
      if (typeof proof!=='string'||typeof seq!=='number'||typeof receivedAt!=='number') throw Error('Invalid stored delivery');
      const packet=JSON.parse(proof);
      exact(packet,['channel','timestamp','nonce','event','signature']);
      const {signature,...message}=packet;
      validateEvent(message.event,policy);
      check(positive(seq) && positive(receivedAt) && positive(message.timestamp) &&
        channel===message.channel && hex(message.nonce) && message.event.eventId===eventId &&
        canonical(message.event)===event && canonical(packet)===proof &&
        verifier.verify(bytes('delivery',message),signatureBytes(signature)),'Invalid delivery proof');
      return {seq,event:message.event,receivedAt};
    } catch(cause) {
      throw Error('Inconsistent merchant inbox record. Reconcile with the deposit journal',{cause});
    }
  }
  async function receive(input:Packet) {
    const packet=structuredClone(input);
    exact(packet,['channel','timestamp','nonce','event','signature']);
    const {signature,...message}=packet;
    const {event,timestamp,nonce}=message;
    check(channel===message.channel && hex(nonce) && positive(timestamp) && Math.abs(Date.now()-timestamp)<=60_000,
      'Wrong merchant channel or stale timestamp');
    validateEvent(event,policy);
    await authenticate(verifier,'delivery',message,signature);
    const encoded=canonical(event);
    const stored=insert.run(event.eventId,encoded,Date.now(),canonical(packet)).changes;
    if(!stored) {
      const old=existing.get(event.eventId);
      check(old?.event===encoded,'Conflicting duplicate event');
      checkedDelivery(old);
    }
    // A lost acknowledgement can be reissued for a new nonce, without
    // repeating the insert or authorizing any recipient account operation.
    const result={channel,nonce,delivery:digest(message),eventId:event.eventId,stored:stored===1};
    return {...result,signature:await signer.signAsync(bytes('accept',result))};
  }
  function history({after=0,limit=25}={}) {
    check(Number.isSafeInteger(after)&&after>=0&&positive(limit)&&limit<=100,'Invalid inbox page');
    return select.all(after,limit).map(checkedDelivery);
  }
  return {receive,history,close(){db.close()}};
}

async function readPayload(stream:import("node:http").IncomingMessage) {
  const chunks=[];
  let count=0;
  for await (const buf of stream) {
    count+=buf.length;
    check(count<=maxBytes,'Webhook exceeds byte limit');
    chunks.push(buf);
  }
  const text=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks));
  const parsed=JSON.parse(text);
  check(canonical(parsed)===text,'Expected canonical JSON');
  return parsed;
}

export async function listenMerchant(inbox:Pick<ReturnType<typeof openMerchantInbox>,"receive">,{port=0}={}) {
  check(port===0||validPort(port),'Invalid listener port');
  let active=0, host:string;
  const server=createServer({headersTimeout:5000,requestTimeout:7000,keepAliveTimeout:1000},async(req,res)=>{
    const {headers}=req;
    res.setHeader('Cache-Control','no-store');
    if(req.method!=='POST'||req.url!==path||headers.host!==host||
       headers.origin!==undefined||headers['content-type']!==json||headers['content-encoding']||
       !positive(Number(headers['content-length']))||Number(headers['content-length'])>maxBytes||active>=4) {
      res.writeHead(400,{Connection:'close'}).end();
      return;
    }
    active++;
    try {
      const response=await inbox.receive(await readPayload(req));
      res.writeHead(200,{'Content-Type':json}).end(canonical(response));
    } catch { res.writeHead(400,{Connection:'close'}).end(); }
    finally { active--; }
  });
  server.maxConnections=12;
  await new Promise<void>((ok,fail)=>{server.once('error',fail);server.listen(port,'127.0.0.1',()=>ok())});
  const bound=server.address();
  if(!bound || typeof bound==='string')throw Error('Expected loopback listener');
  host='127.0.0.1:'+bound.port;
  return {port:bound.port,close:()=>new Promise<void>((ok,fail)=>server.close(e=>e?fail(e):ok()))};
}

function sendLocal(port:number,packet:Packet) {
  const body=Buffer.from(canonical(packet));
  check(body.length<=maxBytes,'Webhook exceeds byte limit');
  return new Promise<{signature:string,nonce:string,eventId:string,channel:string,delivery:string,stored:boolean}>((ok,fail)=>{
    const req=request({method:'POST',hostname:'127.0.0.1',port,path,agent:false,signal:AbortSignal.timeout(8000),
      headers:{'content-type':json,'content-length':body.length}},response=>{
      if(response.statusCode!==200 || response.headers['content-type']!==json) {
        response.destroy();
        fail(Error('Merchant rejected webhook'));
      } else readPayload(response).then(ok,fail);
    });
    req.once('error',fail);
    req.end(body);
  });
}

// The persistent deposit journal doubles as a replayable outbox. A fresh
// relay begins at entry zero and the merchant's inbox deduplicates by leg.
export function merchantRelay({index,reader,port,...config}:Merchant & {index:ReturnType<typeof import("./index.mjs").openIndex>;reader:Orethium;port:number}) {
  check(validPort(port),'Use a destination port on IPv4 loopback');
  const {policy,channel,signer,verifier}=settings(config,false);
  let after=0, active=false;
  async function flush() {
    check(!active,'Another merchant scan is in progress');
    active=true;
    try {
      const update=await index.sync(reader);
      check(update.network===policy.network,'Unexpected source network');
      const page=index.history({after,limit:50});
      if(page.items.length) {
        // Confirm the saved prefix against the independently pinned reader
        // before signing stored deliveries, including on a cold restart.
        const verified=await index.verify(reader);
        check(verified.verified && verified.network===policy.network && page.network===policy.network &&
          verified.cursor.hash===page.cursor.hash && verified.deliveries>=after+page.items.length,'Journal changed during scan');
      }
      let accepted=0,duplicates=0,skipped=0;
      for(const item of page.items) {
        const {seq,internal,...event}=item;
        check(seq===after+1 && typeof internal==='boolean','Unexpected journal sequence');
        if(internal || event.to!==policy.recipient || !policy.symbols.includes(event.symbol)) skipped++;
        else {
          validateEvent(event,policy);
          const nonce=randomBytes(32).toString('hex');
          const message={channel,event,nonce,timestamp:Date.now()};
          const signed={...message,signature:await signer.signAsync(bytes('delivery',message))};
          const ack=await sendLocal(port,signed);
          exact(ack,['channel','nonce','delivery','eventId','stored','signature']);
          const {signature,...result}=ack;
          check(ack.nonce===nonce && ack.eventId===event.eventId && ack.channel===channel &&
            ack.delivery===digest(message) && typeof ack.stored==='boolean','Wrong merchant receipt');
          await authenticate(verifier,'accept',result,signature);
          if(ack.stored)accepted++;
          else duplicates++;
        }
        after=seq;
      }
      return {accepted,duplicates,skipped,after,more:!!page.nextAfter || update.blocks===32};
    } finally { active=false; }
  }
  /** @param {{signal:AbortSignal,interval?:number,onError:(error:Error)=>unknown}} options */
  async function run({signal,interval=3000,onError}:{signal:AbortSignal;interval?:number;onError:(error:Error)=>unknown}) {
    check(signal instanceof AbortSignal && positive(interval) && interval>=500 && interval<=60_000 &&
      typeof onError==='function','Provide cancellation, error reporting and 500 to 60000 ms interval');
    let wait=interval;
    while(!signal.aborted) {
      try {
        const result=await flush();
        wait=result.more?0:interval;
      } catch(error) {
        await onError(error instanceof Error?error:Error("Merchant scan failed"));
        wait=Math.min(60_000,Math.max(interval,wait*2));
      }
      if(wait && !signal.aborted)await pause(wait,undefined,{signal}).catch(e=>{if(e.name!=='AbortError')throw e});
    }
  }
  return {flush,run};
}
