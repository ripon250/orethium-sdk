import type {Orethium,Address,Credit} from '../sdk/index.mjs';
import type {Checkpoint} from '../sdk/exchange.mjs';
type DBRow=Record<string,import('node:sqlite').SQLOutputValue>;
interface Policy {
  network:string;genesis:string;confirmations:number;addresses:Address[];
  symbols:string[];additionalCustody?:Address[];
}
// Local, watch-only deposit accounting for the certified Orethium reader.
import {DatabaseSync} from 'node:sqlite';
import {lstatSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {validAddress} from '../sdk/index.mjs';
import {connectExchange} from '../sdk/exchange.mjs';
import {canonical, check} from '../network/protocol.mjs';

const hex = (s:unknown):s is string => typeof s==='string' && /^[0-9a-f]{64}$/.test(s);
const positive = (n:unknown):n is number => typeof n==="number" && Number.isSafeInteger(n) && n>0;
const format = 'OTH-DEPOSITS-1';
function unique<T>(items:T[], validate:(item:T)=>boolean, min:number, max:number) {
  check(Array.isArray(items) && items.length>=min && items.length<=max &&
    [...items].every(validate) && new Set(items).size===items.length,'Invalid, missing or duplicate deposit policy item');
  return [...items].sort();
}
function policy(raw:Policy) {
  check(raw && Object.getPrototypeOf(raw)===Object.prototype &&
    Object.keys(raw).every(k=>['genesis','network','addresses','symbols','confirmations','additionalCustody'].includes(k)),
    'Unexpected deposit policy fields');
  const {genesis,network,confirmations}=raw;
  check(hex(genesis) && hex(network),'Use independently checked genesis and network hashes');
  check(positive(confirmations) && confirmations<=128,'Confirmations must be between 1 and 128');
  const addresses=unique<`OTH${string}`>(raw.addresses,validAddress,1,10000);
  const symbols=unique<string>(raw.symbols,s=>typeof s==='string' && /^[A-Z][A-Z0-9]{1,11}$/.test(s),1,256);
  const additionalCustody=unique<`OTH${string}`>(raw.additionalCustody===undefined?[]:raw.additionalCustody,validAddress,0,10000);
  const own=new Set(addresses);
  check(!additionalCustody.some(a=>own.has(a)),'A deposit address already belongs to custody');
  return {format,genesis,network,confirmations,addresses,symbols,additionalCustody};
}

async function checkedSource(node:Orethium,p:Policy,checkpoint:{height:number}) {
  const adapter=await connectExchange(node,p.genesis);
  check(adapter.network===p.network,'Deposit network mismatch');
  const tip=await node.status();
  check(tip.readOnly===true && tip.connected===true && tip.network===p.network &&
    tip.genesis===p.genesis && Number.isSafeInteger(tip.height) &&
    tip.height >= (checkpoint.height ? checkpoint.height+p.confirmations-1 : 0),
    'A connected read-only replica at the confirmed checkpoint is required');
  return adapter;
}

function initialize(db:import('node:sqlite').DatabaseSync,p:Policy) {
  db.exec(`BEGIN IMMEDIATE;
    CREATE TABLE settings(id INTEGER PRIMARY KEY CHECK(id=1), policy TEXT NOT NULL) STRICT;
    CREATE TABLE blocks(height INTEGER PRIMARY KEY CHECK(height>=0), hash TEXT NOT NULL UNIQUE,
      deliveries INTEGER NOT NULL CHECK(deliveries>=0)) STRICT;
    CREATE TABLE events(seq INTEGER PRIMARY KEY, eventId TEXT NOT NULL UNIQUE,
      height INTEGER NOT NULL CHECK(height>0) REFERENCES blocks(height),
      address TEXT NOT NULL, symbol TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount>0),
      internal INTEGER NOT NULL CHECK(internal IN (0,1)), payload TEXT NOT NULL) STRICT;
    CREATE INDEX by_height ON events(height,seq);
    CREATE INDEX by_address ON events(address,symbol,seq);`);
  db.prepare('INSERT INTO settings VALUES (1,?)').run(canonical(p));
  db.prepare('INSERT INTO blocks VALUES (0,?,0)').run(p.genesis);
  db.exec('COMMIT');
}

// Verify the configured source before creating anything on disk. Never replace
// an existing file. Opening an index and creating one are separate operations.
export async function createIndex(file:string,config:Policy,node:Orethium) {
  const p=policy(config);
  await checkedSource(node,p,{height:0});
  const path=resolve(file);
  check(path.endsWith('.sqlite'),'Choose a new .sqlite file in a dedicated private directory');
  writeFileSync(path,'',{flag:'wx',mode:0o600});
  const db=new DatabaseSync(path);
  try {
    db.exec('PRAGMA synchronous=FULL');
    initialize(db,p);
    return {format,network:p.network,cursor:{height:0,hash:p.genesis}};
  } finally { db.close() }
}

export function openIndex(file:string,config:Policy,{readOnly=false}={}) {
  const p=policy(config);
  const path=resolve(file);
  check(path.endsWith('.sqlite') && lstatSync(path).isFile(),'Expected an existing deposit index');
  const recipients=new Set(p.addresses),custody=new Set([...p.addresses,...p.additionalCustody]);
  const accepted=new Set(p.symbols);
  const db=new DatabaseSync(path,{readOnly,enableForeignKeyConstraints:true});
  const encode=canonical(p);
  const loadPolicy=()=>check(db.prepare('SELECT policy FROM settings WHERE id=1').get()?.policy===encode,
    'Deposit policy mismatch. Rebuild separately from genesis');
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=2500; PRAGMA synchronous=FULL;');
    loadPolicy();
    check(db.prepare('PRAGMA quick_check').get()?.quick_check==='ok' &&
      !db.prepare('PRAGMA foreign_key_check').get(),'Invalid local index');
    const initial=db.prepare('SELECT * FROM blocks WHERE height=0').get();
    check(initial?.hash===p.genesis && initial.deliveries===0 &&
      db.prepare('SELECT count(*) = max(height)+1 AS ok FROM blocks').get()?.ok===1 &&
      !db.prepare('SELECT 1 FROM blocks b WHERE b.deliveries != (SELECT COUNT(*) FROM events WHERE height=b.height) LIMIT 1').get(),
      'Missing deposit records. Rebuild separately from genesis');
  } catch(error) { db.close(); throw error }

  function cursor(){
    const row=db.prepare('SELECT height,hash FROM blocks ORDER BY height DESC LIMIT 1').get();
    if(typeof row?.height!=='number' || !Number.isSafeInteger(row.height) || row.height<0 ||
       typeof row.hash!=='string' || !hex(row.hash) || (row.height===0&&row.hash!==p.genesis))
      throw Error('Invalid deposit checkpoint. Verify the journal before use');
    return {height:row.height,hash:row.hash};
  }
  const same=(a:DBRow|Checkpoint,b:Checkpoint)=>a.height===b.height && a.hash===b.hash;
  const select='SELECT seq,eventId,height,address,symbol,amount,internal,payload FROM events';
  const rowFor=(credit:Credit,point:Checkpoint)=>{
    const {height,txId,index,eventId,symbol,amount,from,operator,to}=credit;
    check(credit.blockHash===point.hash && height===point.height && hex(point.hash) &&
      typeof txId==='string' && /^[A-F0-9]{64}$/.test(txId) && Number.isSafeInteger(index) && index>=0 &&
      eventId===p.network+':'+txId+':'+index && accepted.has(symbol) && recipients.has(to) &&
      credit.assetId==='orethium:'+p.network+':'+symbol && positive(amount) &&
      validAddress(from) && validAddress(operator),'Unexpected deposit leg');
    return {eventId,height,address:to,symbol,amount,internal:Number(custody.has(from)||custody.has(operator)),payload:canonical(credit)};
  };
  // History and totals must describe the same delivery, even when offline.
  // This local consistency check cannot replace a certified verify() scan.
  const deliveries='SELECT e.*,b.hash FROM events e LEFT JOIN blocks b ON b.height=e.height';
  /** @param {Record<string,import('node:sqlite').SQLOutputValue>} row */
  function checkedDelivery(row:DBRow) {
    const {seq,hash,...stored}=row;
    try {
      if(typeof stored.payload!=='string'||typeof seq!=='number')throw Error('Invalid stored payload');
      const credit:Credit=JSON.parse(stored.payload);
      check(positive(stored.height)&&hex(hash),"Invalid delivery block");
      const expected=rowFor(credit,{height:stored.height,hash});
      check(positive(seq) && Object.entries(expected).every(([k,v])=>v===stored[k]),'Delivery fields differ');
      return {...credit,seq,internal:!!stored.internal};
    } catch(cause) {
      throw Error('Inconsistent deposit record. Verify the journal before use',{cause});
    }
  }
  function transaction<T>(writing:boolean,fn:()=>T) {
    db.exec(writing?'BEGIN IMMEDIATE':'BEGIN');
    try {
      loadPolicy();
      const result=fn();
      db.exec('COMMIT');
      return result;
    } catch(error) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
  }
  const scanOptions={addresses:p.addresses,symbols:p.symbols,confirmations:p.confirmations};
  async function sync(node:Orethium,limit=32) {
    check(!readOnly,'Read-only deposit index');
    check(positive(limit) && limit<=100,'Use a scan size of 1 to 100 blocks');
    let previous=cursor();
    const desk=await checkedSource(node,p,previous);
    return desk.scan({...scanOptions,cursor:previous,limit,commit:entry=>{
      // Acquire the write lock only after certificate and successor checks.
      // A second scanner must either observe the new cursor or stop.
      transaction(true,()=>{
        const point=entry.cursor;
        check(same(cursor(),previous) && point.height===previous.height+1 && entry.network===p.network,
          'Deposit checkpoint changed. Retry from the saved position');
        db.prepare('INSERT INTO blocks VALUES (?,?,?)').run(point.height,point.hash,entry.credits.length);
        const insert=db.prepare('INSERT INTO events(eventId,height,address,symbol,amount,internal,payload) VALUES(?,?,?,?,?,?,?)');
        for (const credit of entry.credits) {
          const row=rowFor(credit,point);
          insert.run(row.eventId,row.height,row.address,row.symbol,row.amount,row.internal,row.payload);
        }
      });
      previous=entry.cursor;
    }});
  }

  // Compare the saved prefix with a fresh certificate-verified scan. No writes.
  async function verify(node:Orethium) {
    const saved=cursor();
    const desk=await checkedSource(node,p,saved);
    const block=db.prepare('SELECT * FROM blocks WHERE height=?');
    const events=db.prepare(select+' WHERE height=? ORDER BY seq');
    let position={height:0,hash:p.genesis},count=0;
    while (position.height<saved.height) {
      const result=await desk.scan({...scanOptions,cursor:position,limit:Math.min(32,saved.height-position.height),
        commit:({cursor:point,credits})=>{
          const local=block.get(point.height);
          check(local && same(local,point) && local.deliveries===credits.length,'Stored certificate checkpoint differs');
          const rows=events.all(point.height);
          check(rows.length===credits.length,'Stored delivery count differs');
          for (let i=0;i<rows.length;i++) {
            const {seq,...stored}=rows[i];
            check(seq===++count && canonical(stored)===canonical(rowFor(credits[i],point)),
              'Stored deposit differs from certified history');
          }
        }});
      check(result.blocks>0,'Source behind saved confirmation window');
      position=result.cursor;
    }
    check(same(position,saved) && same(saved,cursor()),'Index changed during verification. Retry');
    return {verified:true,network:p.network,cursor:saved,deliveries:count};
  }

  function balances() {
    return transaction(false,()=>{
      const rows=new Map<string,{address:string;symbol:string;inbound:bigint;internal:bigint}>();
      // Lifetime credits can exceed both JS safe integers and SQLite SUM.
      for (const row of db.prepare(deliveries+' ORDER BY e.address,e.symbol,e.seq').iterate()) {
        const {to:address,symbol,amount,internal}=checkedDelivery(row);
        const key=address+':'+symbol;
        const total=rows.get(key)??{address,symbol,inbound:0n,internal:0n};
        total[internal?'internal':'inbound']+=BigInt(amount);
        rows.set(key,total);
      }
      return {network:p.network,cursor:cursor(),decimals:6,units:'base units',items:[...rows.values()].map(
        ({address,symbol,inbound,internal})=>({address,symbol,inbound:String(inbound),internal:String(internal)}))};
    });
  }

  function history({after=0,limit=50}={}) {
    check(Number.isSafeInteger(after) && after>=0 && positive(limit) && limit<=100,'Invalid history page');
    return transaction(false,()=>{
      const rows=db.prepare(deliveries+' WHERE e.seq>? ORDER BY e.seq LIMIT ?').all(after,limit+1);
      const items=rows.slice(0,limit).map(checkedDelivery);
      return {network:p.network,cursor:cursor(),items,nextAfter:rows.length>limit?items.at(-1)!.seq:null};
    });
  }
  return {sync,verify,balances,history,close(){db.close()}};
}
