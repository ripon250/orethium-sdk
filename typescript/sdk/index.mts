import type * as API from '../../sdk/index.mjs';
type Client = API.Orethium;
type Transfer = Parameters<Client['streamTransfers']>[1][number] & {payments?:never};
type Payment = Parameters<Client['payMany']>[1][number];
type Planned = Transfer | {type:'multiTransfer';payments:Payment[];memo:string};
type StreamOptions = NonNullable<Parameters<Client['streamTransfers']>[2]> & {memo?:string} & NonNullable<Parameters<Source['committee']>[1]>;
type Source = ReturnType<typeof compactSource>;
type StreamContext = {
  reader:Source;committeeData:Awaited<ReturnType<Source['committee']>>;
  network:string;nonce:number;batchSize:number;pin:string;
  signal?:AbortSignal;onBlock?:StreamOptions['onBlock'];
};
type Paging = API.PageOptions & {symbol?:string;address?:API.Address;sort?:string;q?:string;kind?:API.Kind};
import {signLogin} from './proofs.mjs';
import {planDigest} from '../ledger/atomic.mjs';
import {invoiceMemo} from '../ledger/invoices.mjs';
import {compactSource, verifyArchive} from './light10.mjs';
export {createProof,verifyProof,signLogin} from './proofs.mjs';
export {buildPublication,matchPublication} from '../web/publication.js';
export { generateFastWallet, generateEnvelopeWallet, keyVersion } from '../ledger/index.mjs';
import { addressFromPublicKey,makeTx,signingBytes,verifyTx,CHAIN_ID,signBatch,keyVersion,generateWallet, signTx, validAddress, UNIT, SUPPLY } from '../ledger/index.mjs';
export { generateWallet, signTx, validAddress, UNIT };
export function amount(value:string|number) {
  if(typeof value!=='string'&&typeof value!=='number')throw Error('Expected a decimal amount');
  const s = String(value);
  if (!/^\d{1,10}(\.\d{1,6})?$/.test(s)) throw Error('Use up to 6 decimal places');
  const [whole, fraction = ''] = s.split('.');
  const result = Number(whole) * UNIT + Number(fraction.padEnd(6, '0'));
  if (!Number.isSafeInteger(result) || result <= 0 || result>SUPPLY) throw Error('Invalid transfer amount');
  return result;
}
// Check the entire stream before spending nonces on its first signed prefix.
function validMemo(memo:unknown){
  return typeof memo==='string'&&memo.length<=120&&memo.isWellFormed()&&
    (memo===''||(memo.trim().length>0&&!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(memo)));
}
function transferPlan(signer:Pick<API.Wallet,'publicKey'|'address'>,network:string,first:number,payments:readonly API.Transfer04[]){
  if(keyVersion(signer.publicKey)!==4||addressFromPublicKey(signer.publicKey)!==signer.address)
    throw Error('Expected a matching Suite 04 wallet');
  if(typeof network!=='string'||!/^[a-f0-9]{64}$/.test(network))throw Error('Expected a network pin');
  if(!Array.isArray(payments)||payments.length<1||payments.length>48||
    !Number.isSafeInteger(first)||first<1||first>Number.MAX_SAFE_INTEGER-(payments.length-1))
    throw Error('Expected 1 to 48 transfers with consecutive positive nonces');
  let remaining=SUPPLY;
  return Array.from(payments,(row:API.Transfer04,index)=>{
    if(!row||Object.getPrototypeOf(row)!==Object.prototype||
       Reflect.ownKeys(row).some(k=>k!=='to'&&k!=='amount'&&k!=='memo'))throw Error('Unexpected transfer field');
    const {to,amount,memo}=row;
    if(!validAddress(to)||to===signer.address||!Number.isSafeInteger(amount)||amount<=0||amount>remaining||
       (memo!==undefined&&!validMemo(memo)))throw Error('Invalid transfer');
    remaining-=amount;
    const payment=memo===undefined?{to,amount}:{to,amount,memo};
    return {payment,nonce:first+index,action:{type:'transfer',...payment,network}};
  });
}
// Validate and snapshot the complete plan before handing work to the native
// signing pool. Every row still produces two independent signatures.
export async function signTransfers04(wallet:API.Wallet,network:string,firstNonce:number,payments:readonly API.Transfer04[]):Promise<API.Tx[]>{
  const signer={address:wallet.address,publicKey:wallet.publicKey,privateKey:wallet.privateKey};
  const plan=transferPlan(signer,network,firstNonce,payments);
  return signBatch(plan.map(({nonce,action})=>({wallet:signer,nonce,action})));
}
// External devices must reconstruct and display the canonical intent. Never
// request a private key, accept a replacement transaction or trust a device ID.
export async function approveTransfer04(signer:Pick<API.Wallet,'publicKey'|'address'>,network:string,nonce:number,
  payment:API.Transfer04,approve:(review:API.Review04)=>Promise<string>):Promise<API.Tx>{
  const {address,publicKey}=signer;
  const [plan]=transferPlan({address,publicKey},network,nonce,[payment]);
  const bytes=Uint8Array.from(signingBytes(address,nonce,plan.action,publicKey));
  const signature=await approve(Object.freeze({chainId:CHAIN_ID,address,publicKey,network,nonce,payment:Object.freeze(plan.payment),bytes}));
  const tx=makeTx(address,nonce,plan.action,publicKey,signature) as API.Tx;
  if(!verifyTx(tx))throw Error('Missing or invalid hybrid approval');
  return tx;
}
function checkBudget(account:API.Account,total:number,recipients:Payment[]){
  if(!Number.isSafeInteger(account.balance)||total>account.balance)
    throw Error('Insufficient OTH balance for payout stream');
  const now=Date.now(), pending=account.pendingLimit;
  const limit=pending&&pending.readyAt<=now?pending.amount:account.dailyLimit;
  const spent=account.day===Math.floor(now/86400000)?account.spentToday:0;
  if(limit&&total>limit-spent!)throw Error('Daily spending limit exceeded by stream');
  const shield=account.shield;
  if(shield?.incident?.endsAt!>now)throw Error('Emergency suspension is active');
  if(shield?.restricted&&recipients.some(({to})=>!(shield.contacts?.[to]!<=now)))
    throw Error('Contact-only mode requires an active trusted recipient for every payment');
}
// A rejected final group would otherwise leave the sender with spent nonces
// and no credits. Check reserved references before the first group. A later
// competing payment is still resolved by the ledger at settlement.
async function checkInvoices(client:Orethium,network:string,planned:Planned[]){
  const requests=new Map<API.Address,string[]>();
  for(const action of planned){
    if(!invoiceMemo(action.memo))continue;
    for(const {to,amount} of action.payments??[action as Transfer]){
      if(!requests.has(to))requests.set(to,[]);
      requests.get(to)!.push(amount+'/'+action.memo);
    }
  }
  if(!requests.size)return;
  // Most streams contain one invoice. Bound the number of reads even for
  // a distribution with thousands of recipients sharing the same reference.
  let accounts:API.LedgerState['accounts'];
  if(requests.size===1){
    const [to]=requests.keys();
    const recipient=await client.account(to);
    if(recipient?.address!==to)throw Error('Wrong invoice recipient');
    accounts={[to]:recipient};
  }else{
    const snapshot=await client.state();
    if(snapshot?.network!==network||!snapshot.accounts)throw Error('Wrong invoice network');
    accounts=snapshot.accounts;
  }
  for(const [to,references] of requests){
    const claims=accounts[to]?.settledInvoices;
    if(claims&&references.some(key=>Object.hasOwn(claims,key)))
      throw Error('Already paid this invoice or payment request');
  }
}
function unconfirmed(cause:unknown,transactionIds:string[]){
  const detail=cause instanceof Error?cause.message:'Submission could not be confirmed';
  return Object.assign(Error(detail+'. Check the original transaction IDs before retrying.',{cause}),
    {code:'OTH_SUBMISSION_UNCONFIRMED',transactionIds});
}
/** @typedef {{pin?:string, planPin?:string, lineage?:unknown, batchSize?:number, memo?:string, signal?:AbortSignal, onBlock?:(block:import('./index.mjs').StreamReceipt)=>unknown}} StreamOptions */
export class Orethium {
  /** @readonly @type {string} */
 readonly url!:string;
  constructor(url = 'http://127.0.0.1:19748') {
    const u = new URL(url);
    if (u.hostname !== '127.0.0.1' || u.protocol !== 'http:') throw Error('Use a loopback node only');
    Object.defineProperty(this,'url',{value:u.origin,enumerable:true,writable:false,configurable:false});
  }
  async request<T=unknown>(path:string, data?:object):Promise<T> {
    if(typeof path!=='string'||path.includes('\\')||path.split('?')[0].split('/').some(part=>/^([.]|%2e){1,2}$/i.test(part)))throw Error('Invalid API path');
    // Freeze the wire payload before requesting the asynchronous session.
    const body=data?JSON.stringify(data):undefined;
    const options = data
      ? {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-oth-local': (await this.request<{token:string}>('session')).token },
          body,
        }
      : {};
    const response = await fetch(this.url + '/api/' + path, {
      ...options,
      signal: AbortSignal.timeout(30000), redirect:'error',
    });
    if(response.status===204&&path==='rpc')return null as T;
    const result = await response.json();
    if (!response.ok) throw Error(result.error);
    return result;
  }
  network():ReturnType<Client['network']>{return this.request('network')}
  assets(options:Paging={}):ReturnType<Client['assets']>{return this.request('assets?'+new URLSearchParams(options as Record<string,string>))}
  portfolio(address:API.Address,options:Paging={}):ReturnType<Client['portfolio']>{
    if(!validAddress(address))throw Error('Invalid OTH address');
    return this.request('portfolio/'+address+'?'+new URLSearchParams(options as Record<string,string>));
  }
  credits(height:number,options:Paging={}):ReturnType<Client['credits']>{
    if(!Number.isSafeInteger(height)||height<1)throw Error('Invalid block height');
    return this.request('credits/'+height+'?'+new URLSearchParams(options as Record<string,string>));
  }
  quote(symbol:string,options:Parameters<Client['quote']>[1]):ReturnType<Client['quote']>{
    if(!/^[A-Z][A-Z0-9]{1,11}$/.test(symbol)||typeof symbol!=='string')throw Error('Invalid token symbol');
    return this.request('quote/'+symbol+'?'+new URLSearchParams(options as object as Record<string,string>));
  }
  tokens(options:Paging={}):ReturnType<Client['tokens']> { return this.request('tokens?'+new URLSearchParams(options as Record<string,string>)); }
  token(symbol:string):ReturnType<Client['token']> { return this.request('token/'+encodeURIComponent(symbol)); }
  holders(symbol:string,options:Paging={}):ReturnType<Client['holders']> { return this.request('token/'+encodeURIComponent(symbol)+'/holders?'+new URLSearchParams(options as Record<string,string>)); }
  activity(symbol:string,options:Paging={}):ReturnType<Client['activity']> { return this.request('token/'+encodeURIComponent(symbol)+'/activity?'+new URLSearchParams(options as Record<string,string>)); }
  publications(options:Paging={}):ReturnType<Client['publications']> { return this.request('publications?'+new URLSearchParams(options as Record<string,string>)); }
  publication(id:string):ReturnType<Client['publication']> { return this.request('publication/'+encodeURIComponent(id)); }
  receipt(id:string):ReturnType<Client['receipt']> { return this.request('transaction/'+encodeURIComponent(id)); }
  async signIn(wallet:API.Wallet,pinnedNetwork:string):ReturnType<Client['signIn']> {
    const signer={...wallet};
    const {challenge}=await this.request<{challenge:API.Challenge}>('auth/challenge',{address:signer.address,publicKey:signer.publicKey});
    const proof=await signLogin(signer,challenge,{network:pinnedNetwork,origin:this.url});
    return this.request('auth/verify',{proof});
  }
  session(session:string):ReturnType<Client['session']> { return this.request('auth/session',{session}); }
  signOut(session:string):ReturnType<Client['signOut']> { return this.request('auth/logout',{session}); }
  status():ReturnType<Client['status']> {
    return this.request('status');
  }
  state():ReturnType<Client['state']> {
    return this.request('state');
  }
  account(address:API.Address):ReturnType<Client['account']> {
    if (!validAddress(address)) throw Error('Invalid OTH address');
    return this.request('account/' + address);
  }
  block(height:number):ReturnType<Client['block']> {
    if (!Number.isSafeInteger(height) || height < 0) throw Error('Invalid height');
    return this.request('block/' + height);
  }
  faucet(to:API.Address):ReturnType<Client['faucet']> {
    return this.request('faucet', { to });
  }
  async submit(txs:API.Tx[]):Promise<API.Receipt> {
    const ids=Array.isArray(txs)?txs.map(tx=>tx?.id):[];
    try{
      const receipt=await this.request<API.Receipt>('submit',{txs});
      if(!Array.isArray(receipt?.txs)||!ids.length||receipt.txs.length!==ids.length||
        !ids.every((id,i)=>typeof id==='string'&&receipt.txs[i]?.id===id)||
        !Number.isSafeInteger(receipt.height)||receipt.height<1||
        typeof receipt.hash!=='string'||!/^[a-f0-9]{64}$/.test(receipt.hash))
        throw Error('Unexpected submission receipt');
      return receipt;
    }catch(error){
      if(!ids.length||!ids.every(id=>typeof id==='string'&&/^[0-9A-F]{64}$/.test(id)))throw error;
      throw unconfirmed(error,ids);
    }
  }
  async rpc<T=unknown>(method:string, params:Record<string,unknown> = {}):Promise<T> {
    const payload = {jsonrpc:'2.0',id:1,method,params:structuredClone(params)};
    const info=await this.network();
    const data = info.readOnly
      ? await fetch(this.url+'/api/rpc',{method:'POST',headers:{'content-type':'application/json'},
          body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(30000)}).then(async response=>{
            if(!response.ok)throw Error('Read-only RPC rejected this request');
            return response.json();
          })
      : await this.request<API.RpcReply>('rpc',payload);
    if(data.jsonrpc!=='2.0'||data.id!==1)throw Error('Unmatched RPC response');
    if (data.error) throw Error(data.error.message);
    return data.result;
  }
  events(onMessage:Parameters<Client['events']>[0]) {
    if(typeof onMessage!=='function')throw TypeError('An event callback is required');
    const channel = new WebSocket(this.url.replace('http:', 'ws:') + '/api/events');
    // Notifications are refresh hints only. Finality requires a verified receipt.
    let network:string|undefined,ended=false;
    const digest:(value:unknown)=>boolean=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
    const types=new Set(['ready','validators','block','sync','offline']);
    const invalid=()=>{
      ended=true;
      channel.close(4002,'Invalid network notification');
    };
    channel.onmessage = ({data}) => {
      if(ended)return;
      if(typeof data!=='string'||data.length>1_048_576)return invalid();
      let event:Parameters<Parameters<Client['events']>[0]>[0];
      try{event=JSON.parse(data)}catch{return invalid()}
      if(!event||!types.has(event.type)||!digest(event.tip)||!digest(event.network)||
        !Number.isSafeInteger(event.height)||event.height<0||
        (network===undefined?event.type!=='ready':network!==event.network||event.type==='ready')||
        ('connected' in event&&typeof event.connected!=='boolean'))return invalid();
      if(event.type==='block'){
        if(!Array.isArray(event.transactions)||event.transactions.length>256||
          event.transactions.some(id=>typeof id!=='string'||!/^[A-F0-9]{64}$/.test(id))||
          new Set(event.transactions).size!==event.transactions.length)return invalid();
      }else if('transactions' in event)return invalid();
      network=event.network;
      onMessage(event);
    };
    return channel;
  }
  async prepare(wallet:API.Wallet, ...actions:API.Action[]):Promise<API.Tx[]> {
    // The caller can reuse a draft or switch wallets during either read.
    const signer={...wallet},plan=structuredClone(actions);
    const { network } = await this.status();
    const { nonce } = await this.account(signer.address);
    return signBatch(plan.map((a, i) => {
      if (a.network !== undefined && a.network !== network) throw Error('Wrong installation');
      return {wallet:signer,nonce:nonce+i+1,action:{...a,network}};
    }));
  }
  // Each payment retains a distinct nonce and both signatures. A multi-part
  // plan produces no credits until the final authorized part is accepted.
  /** @param {StreamOptions} [options] */
  async streamTransfers(wallet:API.Wallet,actions:Transfer[],options:StreamOptions={}) {
    let {batchSize=16,signal,onBlock,pin}=options;
    if(!Array.isArray(actions)||actions.length<1||actions.length>4096||
      !Number.isInteger(batchSize)||batchSize<1||batchSize>48) throw Error('Use 1–4096 transfers and a batch size of 1–48');
    if(onBlock!==undefined&&typeof onBlock!=='function')throw Error('Expected a receipt callback');
    const source={...wallet}, planned=structuredClone(actions);
    if(![3,4].includes(keyVersion(source.publicKey)))throw Error('Stream requires a hybrid signer');
    signal?.throwIfAborted();
    const [{network,gateway},account]=await Promise.all([this.status(),this.account(source.address)]);
    if(gateway&&batchSize>16)batchSize=16;
    const invoices=new Set();
    let total=0;
    for(const action of planned){
      if(action?.type!=='transfer'||!validAddress(action.to)||action.to===source.address||
         Object.getPrototypeOf(action)!==Object.prototype||
         (Object.hasOwn(action,'memo')&&!validMemo(action.memo))||
         !Number.isSafeInteger(action.amount)||action.amount<1||(action.network!==undefined&&action.network!==network)||
         Object.keys(action).some(k=>!['type','to','amount','network','memo'].includes(k)))throw Error('Invalid transfer in stream');
      if(invoiceMemo(action.memo)){
        const key=action.to+'/'+action.amount+'/'+action.memo;
        if(invoices.has(key))throw Error('Duplicate invoice in transfer stream');
        invoices.add(key);
      }
      total+=action.amount;
      if(!Number.isSafeInteger(total)||total>SUPPLY)throw Error('Combined transfer exceeds supply');
    }
    checkBudget(account,total,planned);
    signal?.throwIfAborted();
    const reader=compactSource(this.url);
    if(pin===undefined)pin=(await this.block(0)).hash;
    const committeeData=await reader.committee(pin,options);
    if(committeeData.genesis.network!==network)throw Error('Wrong installation');
    return this.#stream(source,planned,{network,nonce:account.nonce,batchSize,signal,onBlock,pin,reader,committeeData});
  }
  // One hybrid signature pair per ordered group of <=2,048 recipients.
  // Recipients across blocks are credited together. No automatic retry.
  /** @param {StreamOptions} [options] */
  async streamPayouts(wallet:API.Wallet,payments:Payment[],options:StreamOptions={}) {
    const {pin,memo='',signal,onBlock}=options;
    if(!Array.isArray(payments)||!payments.length||payments.length>65536)
      throw Error('Use 1–65536 distinct recipients');
    if(typeof pin!=='string'||!/^[0-9a-f]{64}$/.test(pin))throw Error('Supply a trusted genesis pin');
    if(!validMemo(memo))throw Error('Invalid memo');
    if(onBlock!==undefined&&typeof onBlock!=='function')throw Error('Expected a receipt callback');
    const source={...wallet};
    if(![3,4].includes(keyVersion(source.publicKey)))throw Error('Stream requires a hybrid signer');
    signal?.throwIfAborted();
    const entries=structuredClone(payments),seen=new Set(),planned:Planned[]=[];
    let total=0;
    for(const item of entries){
      if(!item||Object.getPrototypeOf(item)!==Object.prototype||Object.keys(item).length!==2||
        !Object.hasOwn(item,'to')||!Object.hasOwn(item,'amount')||!validAddress(item.to)||
        item.to===source.address||seen.has(item.to)||!Number.isSafeInteger(item.amount)||item.amount<1)
        throw Error('Invalid, duplicate or self payout');
      seen.add(item.to);
      total+=item.amount;
      if(total>SUPPLY)throw Error('Combined payout exceeds supply');
    }
    const reader=compactSource(this.url);
    const committeeData=await reader.committee(pin,options);
    const {network,profile}=committeeData.genesis;
    let cap=2048;
    if(profile==='testnet'){
      const view=await this.status();
      if(view.network!==network||![512,2048].includes(view.payoutCap!))throw Error('Unexpected payout profile');
      cap=view.payoutCap!;
    }
    if(entries.length>32*cap)throw Error('Too many recipients for this network payout cap');
    for(let i=0;i<entries.length;i+=cap)
      planned.push({type:'multiTransfer',payments:entries.slice(i,i+cap),memo});
    const account=await this.account(source.address);
    checkBudget(account,total,entries);
    const {nonce}=account;
    signal?.throwIfAborted();
    return this.#stream(source,planned,{network,nonce,batchSize:2,signal,onBlock,pin,reader,committeeData});
  }
  async #stream(source:API.Wallet,planned:Planned[],{network,nonce,batchSize,signal,onBlock,pin,reader,committeeData}:StreamContext) {
    if(!Number.isSafeInteger(nonce)||nonce<0||!Number.isSafeInteger(nonce+planned.length))
      throw Error('Invalid account nonce');
    const parts=planned.length,plan=parts>1?planDigest(planned):null;
    if(parts>batchSize)await checkInvoices(this,network,planned);
    const until=Date.now()+30*60_000,receipts=[];
    let previous=0;
    for(let offset=0;offset<parts;offset+=batchSize){
      signal?.throwIfAborted();
      const signed:API.Tx[]=await signBatch(planned.slice(offset,offset+batchSize).map((action,i)=>({
        wallet:source,nonce:nonce+offset+i+1,action:plan===null?{...action,network}:{
          ...action,network,type:action.type==='transfer'?'atomicTransfer':'atomicPayout',
          plan,part:offset+i,parts,until,prevHeight:i===0?previous:0
        }
      })));
      signal?.throwIfAborted();
      const {height,hash,index,blockTransactions}=await this.submit(signed);
      let block:API.Block,selected:API.Tx[];
      try{
        if(height<=previous)throw Error('Unexpected receipt height');
        const frame=await reader.archive(height);
        ({block}=await verifyArchive({pin,height,committeeData,frame,expectedHash:hash}));
        // The gateway can combine disjoint single transfers. Authenticate the entire
        // archive before interpreting its untrusted position hint. Atomic plans
        // and multi-recipient payments still require an exact ordered block.
        selected=block.txs;
        if(index!==undefined||blockTransactions!==undefined){
          if(plan!==null||signed.length!==1||signed[0].action.type!=='transfer'||
             !Number.isSafeInteger(index)||index!<0||index!>=block.txs.length||
             blockTransactions!==block.txs.length||blockTransactions<2||blockTransactions>16||
             !block.txs.every(tx=>tx.action.type==='transfer'))
            throw Error('Unexpected grouped receipt');
          selected=[block.txs[index!]];
        }
        if(selected.length!==signed.length||!signed.every((tx,i)=>selected[i].id===tx.id))
          throw Error('Unexpected certified payment');
      }catch(error){throw unconfirmed(error,signed.map(tx=>tx.id))}
      previous=height;
      const verified:API.StreamReceipt={...block,votes:block.votes.map(v=>v.id),
        ...(index===undefined?{}:{index,blockTransactions}),
        txs:selected.map(({from,nonce,id,action})=>({from,nonce,id,action})),
        paymentStatus:offset+signed.length===parts?'settled':'staged',plan};
      receipts.push(verified);
      if(onBlock)try{await onBlock(structuredClone(verified))}
      catch(cause){
        throw Object.assign(Error('Payment '+verified.paymentStatus+' at block '+height+'. Receipt callback failed.',{cause}),{receipt:verified});
      }
    }
    return receipts;
  }
  async payMany(wallet:API.Wallet,payments:Payment[],memo='') {
    if(![3,4].includes(keyVersion(wallet.publicKey)))throw Error('A hybrid wallet is required');
    return this.send(wallet,{type:'multiTransfer',payments:structuredClone(payments),memo});
  }
  async send(wallet:API.Wallet, ...actions:API.Action[]) {
    const txs = await this.prepare(wallet, ...actions);
    await this.request('simulate', { txs });
    return this.submit(txs);
  }
}
