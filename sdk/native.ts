/** Read-only loopback client. The node verifies blocks. This client trusts that
 * local process and enforces the chain pin and monotonic response heights. */
export type NativeHead = {
  genesis: string; network: string; tip: string; stateRoot: string; height: number;
  votes: number; transactions: number; leaderOrder: number[];
};
export type NativeAccount = {
  address: string; balance: number; staked: number; nonce: number; mined: number; rewards: number;
};
export type NativeSupply = {cap:number; issued:number; decimals:number};
const hex=(text:unknown)=>typeof text==='string' && /^[0-9a-f]{64}$/.test(text);
const amount=(value:unknown)=>Number.isSafeInteger(value)&&Number(value)>=0;
export type NativeBlock = {height:number;hash:string;stateRoot:string;timestamp:number;transactions:number;votes:number};
export type NativeSummary = {index:number;id:string;from:string;type:string;nonce:number;amount:number|null;symbol:string|null;to:string|null};
export type NativeToken = {symbol:string;name:string;owner:string;supply:number;balance:number|null;creatorFeeBps:number|null};
export type Page<T> = {rows:T[];next:string|null};
type Snapshot<T> = {head:NativeHead} & T;
type History<T> = Snapshot<{oldest:number|null} & T>;
export type NativeReceipt = History<{status:'finalized';summary:NativeSummary;block:NativeBlock}|{status:'outsideRecentIndex';summary:null}>;
export type ReconciledTransfer = {id:string} & ({status:'finalized';summary:NativeSummary;block:NativeBlock}|{status:'outsideRecentIndex';summary:null});
export type NativeActivity = History<{status:'indexed';transactions:NativeSummary[];block:string;height:number}|{status:'outsideRecentIndex';transactions:null}>;

function checkAccount(a:NativeAccount,address:string) {
  if(!a||a.address!==address||![a.balance,a.staked,a.nonce,a.mined,a.rewards].every(amount))throw Error('Invalid account response');
}
function checkBlock(b:NativeBlock,head:NativeHead) {
  if(!b||![b.height,b.timestamp,b.transactions,b.votes].every(amount)||!hex(b.hash)||!hex(b.stateRoot)||
    b.height<1||b.height>head.height||(b.height===head.height&&(b.hash!==head.tip||b.stateRoot!==head.stateRoot)))
    throw Error('Invalid block summary');
}
function checkSummary(tx:NativeSummary){
  if(!tx||typeof tx.id!=='string'||!/^[A-F0-9]{64}$/.test(tx.id)||!amount(tx.index)||!amount(tx.nonce)||
    typeof tx.type!=='string'||typeof tx.from!=='string'||(tx.amount!==null&&!amount(tx.amount))||
    (tx.to!==null&&typeof tx.to!=='string')||(tx.symbol!==null&&typeof tx.symbol!=='string'))throw Error('Invalid activity summary');
}
function checkPage(page:Page<NativeToken>,cursor:string,limit:number,owned:boolean) {
  if(!Array.isArray(page?.rows)||page.rows.length>limit)throw Error('Invalid token page');
  for(const item of page.rows){
    if(typeof item?.symbol!=='string'||item.symbol<=cursor||typeof item.name!=='string'||typeof item.owner!=='string'||
      !amount(item.supply)||(item.creatorFeeBps!==null&&!amount(item.creatorFeeBps))||
      (owned?(!amount(item.balance)||!item.balance||item.balance>item.supply):item.balance!==null))throw Error('Invalid token');
    cursor=item.symbol;
  }
  if(page.next!==null&&(page.rows.length!==limit||page.next!==cursor))throw Error('Invalid page cursor');
}
import type {Tx} from './index.mjs';
// Only the declared action fields are allowed over the wire. The verifying
// gateway remains responsible for signature, chain-state and proof checks.
const address=(value:unknown):value is string=>typeof value==='string' && /^OTH[A-Za-z2-7]{58}$/.test(value);
const positive=(value:unknown):value is number=>amount(value)&&Number(value)>0;
const cap=1_000_000_000_000_000;
function allowedAction(tx:Tx,network:string,seats:number,actions:boolean):boolean {
  const a=tx.action;
  if(!a||typeof a!=='object'||Array.isArray(a)||a.network!==network||(!actions&&a.type!=='transfer'))return false;
  const fields=(...keys:string[])=>Object.keys(a).every(k=>k==='type'||k==='network'||keys.includes(k));
  const recipient=(to:unknown):to is string=>address(to)&&to!==tx.from;
  const memo=()=>a.memo===undefined||a.memo===''||(typeof a.memo==='string'&&a.memo.length<=120&&
    a.memo.trim().length>0&&!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(a.memo));
  switch(a.type){
    case 'transfer':
      return fields('to','amount','memo')&&recipient(a.to)&&positive(a.amount)&&a.amount<=cap&&memo();
    case 'multiTransfer': {
      if(!fields('payments','memo')||!memo()||!Array.isArray(a.payments)||!a.payments.length||a.payments.length>2048)return false;
      let total=0;
      const seen=new Set<string>();
      for(const payment of a.payments){
        if(!payment||Object.keys(payment).sort().join(',')!=='amount,to'||!recipient(payment.to)||
          seen.has(payment.to)||!positive(payment.amount)||payment.amount>cap-total)return false;
        seen.add(payment.to);
        total+=payment.amount;
      }
      return true;
    }
    case 'stake':
    case 'unstake':
      return fields('validator','amount')&&positive(a.validator)&&a.validator<=seats&&positive(a.amount)&&a.amount<=cap;
    case 'claimRewards':
      return fields();
    case 'sendToken':
      return fields('to','amount','symbol')&&recipient(a.to)&&positive(a.amount)&&typeof a.symbol==='string'&&
        /^[A-Z][A-Z0-9]{1,11}$/.test(a.symbol)&&a.symbol!=='OTH';
    case 'mine':
      return fields('epoch','solution')&&amount(a.epoch)&&amount(a.solution)&&Number(a.solution)<=0xffff_ffff;
    default:
      return false;
  }
}
const write=Symbol('verified-write');
export class NativeReader {
  #pin:string;
  #url:string;
  #seq=0;
  #height=-1;
  #tip='';
  #network='';
  constructor(pin:string,port=19779) {
    if(!hex(pin)||!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid pin or port');
    this.#pin=pin;
    this.#url='http://127.0.0.1:'+port+'/rpc';
  }
  async #request(method:string,params:unknown[]=[]){
    const id=++this.#seq;
    const response=await fetch(this.#url,{method:'POST',redirect:'error',credentials:'omit',
      headers:{'content-type':'application/json'},body:JSON.stringify({id,jsonrpc:'2.0',method,params}),
      signal:AbortSignal.timeout(65000)});
    if(!response.ok)throw Error('Reader unavailable');
    const row=await response.json();
    const head=row?.result?.head;
    if(row?.id!==id||row.jsonrpc!=='2.0'||row.error||head?.genesis!==this.#pin||
      ![head.tip,head.network,head.stateRoot].every(hex)||![head.height,head.votes,head.transactions].every(amount)||
      !Array.isArray(head.leaderOrder)||![4,7].includes(head.leaderOrder.length)||
      new Set(head.leaderOrder).size!==head.leaderOrder.length||
      !head.leaderOrder.every((n:number)=>Number.isInteger(n)&&n>=1&&n<=head.leaderOrder.length)||
      (this.#network&&head.network!==this.#network)||head.height<this.#height||
      (head.height===this.#height&&head.tip!==this.#tip))throw Error('Unverified, stale or conflicting response');
    this.#height=head.height;
    this.#tip=head.tip;
    this.#network=head.network;
    return row.result;
  }
  async [write](anchor:NativeHead,signed:readonly Tx[],actions:boolean):Promise<Snapshot<{ids:string[];previousTip:string}>>{
    const {genesis,network,height,tip,transactions}=anchor;
    if(!Array.isArray(anchor.leaderOrder)||![4,7].includes(anchor.leaderOrder.length)||genesis!==this.#pin||!hex(tip)||!hex(network)||!amount(height)||!amount(transactions)||
      (this.#network&&network!==this.#network)||height<this.#height||(height===this.#height&&tip!==this.#tip))
      throw Error('Stale or unpinned head');
    if(!Array.isArray(signed)||!signed.length||signed.length>48)throw Error('Expected 1 to 48 signed transactions');
    // Copy plain data once. Reject wallet objects or metadata before any I/O.
    const batch:Tx[]=structuredClone(signed);
    const ids=Array.from(batch,tx=>{
      const key=tx?.publicKey, sig=tx?.signature;
      if(!tx||Object.keys(tx).sort().join(',')!=='action,chainId,from,id,nonce,publicKey,signature'||
        tx.chainId!=='orethium-local-1'||!address(tx.from)||
        !amount(tx.nonce)||!tx.nonce||typeof tx.id!=='string'||!/^[A-F0-9]{64}$/.test(tx.id)||
        typeof key!=='string'||typeof sig!=='string'||key.length!==2668||sig.length!==51968||
        !/^B[A-P][A-Za-z0-9+/]*={0,2}$/.test(key)||!/^B[A-P][A-Za-z0-9+/]*={0,2}$/.test(sig)||
        !allowedAction(tx,network,anchor.leaderOrder.length,actions))
        throw Error(actions?'Expected signed Suite 04 action for this network':'Expected signed Suite 04 transfer for this network');
      return tx.id;
    });
    if(new Set(ids).size!==ids.length)throw Error('Duplicate intent');
    if(batch.filter(tx=>tx.action.type==='mine').length>1)throw Error('Only one mining claim per block');
    const result=await this.#request(actions?'oth_submitActions':'oth_submitVerified',[tip,batch]);
    if(result.previousTip!==tip||result.head.network!==network||result.head.height!==height+1||
      result.head.transactions!==transactions+ids.length||result.head.tip===tip||
      !Array.isArray(result.ids)||result.ids.length!==ids.length||ids.some((id,i)=>id!==result.ids[i]))
      throw Error('Unconfirmed receipt. Reconcile original IDs before retrying');
    return result;
  }
  async head():Promise<NativeHead>{return (await this.#request('oth_getHead')).head}
  async account(address:string):Promise<{head:NativeHead;account:NativeAccount}> {
    const row=await this.#request('oth_getAccount',[address]);
    checkAccount(row.account,address);
    return row;
  }
  async supply():Promise<{head:NativeHead;supply:NativeSupply}>{
    const row=await this.#request('oth_getSupply');
    const s=row.supply;
    if(!s||s.cap!==1_000_000_000_000_000||s.decimals!==6||!amount(s.issued)||s.issued>s.cap)
      throw Error('Invalid supply response');
    return row;
  }
  async accounts(addresses:readonly string[]):Promise<Snapshot<{accounts:NativeAccount[]}>> {
    const keys=[...addresses];
    if(!keys.length||keys.length>16||new Set(keys).size!==keys.length)throw Error('Expected 1 to 16 distinct addresses');
    const row=await this.#request('oth_getAccounts',[keys]);
    if(!Array.isArray(row.accounts)||row.accounts.length!==keys.length)throw Error('Invalid account list');
    keys.forEach((key,i)=>checkAccount(row.accounts[i],key));
    return row;
  }
  async recentBlocks(limit=10):Promise<History<{blocks:NativeBlock[]}>> {
    const row=await this.#request('oth_recentBlocks',[limit]);
    if(!Array.isArray(row.blocks)||row.blocks.length>limit)throw Error('Invalid block list');
    let height=row.head.height;
    for(const block of row.blocks){
      checkBlock(block,row.head);
      if(block.height!==height--)throw Error('Nonconsecutive blocks');
    }
    return row;
  }
  /** Results share a verified tip. An absent ID may be outside the retained window. */
  async reconcileTransfers(original:readonly string[]):Promise<History<{receipts:ReconciledTransfer[]}>> {
    const ids=Array.from(original);
    if(ids.length<1||ids.length>28||new Set(ids).size!==ids.length||
      !ids.every(id=>typeof id==='string'&&/^[A-F0-9]{64}$/.test(id)))throw Error('Expected 1 to 28 distinct transaction IDs');
    const row=await this.#request('oth_reconcileTransfers',[ids]);
    if(!Array.isArray(row.receipts)||row.receipts.length!==ids.length||
      (row.oldest!==null&&(!amount(row.oldest)||row.oldest<1||row.oldest>row.head.height)))throw Error('Invalid reconciliation window');
    for(const [i,id] of ids.entries()){
      const item=row.receipts[i];
      if(item?.id!==id)throw Error('Mismatched transaction ID');
      if(item.status==='outsideRecentIndex'&&item.summary===null&&item.block===undefined)continue;
      checkSummary(item.summary);
      checkBlock(item.block,row.head);
      if(item.status!=='finalized'||item.summary.id!==id||item.summary.index>=item.block.transactions||
        row.oldest===null||item.block.height<row.oldest)throw Error('Invalid reconciled receipt');
    }
    return row;
  }
  async receiptSummary(id:string):Promise<NativeReceipt> {
    const row=await this.#request('oth_getReceiptSummary',[id]);
    if(row.status==='outsideRecentIndex'&&row.summary===null)return row;
    checkSummary(row.summary);
    checkBlock(row.block,row.head);
    if(row.status!=='finalized'||row.summary.id!==id||row.summary.index>=row.block.transactions)throw Error('Invalid receipt');
    return row;
  }
  async activity(address:string,height:number):Promise<NativeActivity> {
    const row=await this.#request('oth_getActivity',[address,height]);
    if(row.status==='outsideRecentIndex'&&row.transactions===null)return row;
    if(row.status!=='indexed'||!hex(row.block)||row.height!==height||height>row.head.height||
      (height===row.head.height&&row.block!==row.head.tip)||!Array.isArray(row.transactions))throw Error('Invalid activity');
    row.transactions.forEach(checkSummary);
    return row;
  }
  async portfolio(address:string,cursor='',limit=25):Promise<Snapshot<{account:NativeAccount;tokens:Page<NativeToken>}>> {
    const row=await this.#request('oth_portfolio',[address,cursor,limit]);
    checkAccount(row.account,address);
    checkPage(row.tokens,cursor,limit,true);
    return row;
  }
  async tokens(cursor='',limit=25):Promise<Snapshot<{tokens:Page<NativeToken>}>> {
    const row=await this.#request('oth_listTokens',[cursor,limit]);
    checkPage(row.tokens,cursor,limit,false);
    return row;
  }
  async validators():Promise<Snapshot<{suite:4;seats:4|7;quorum:3|5;publicLaunch:false;requiredSignatures:string[];transitions:number}>> {
    const row=await this.#request('oth_getValidators');
    if(row.suite!==4||row.seats!==row.head.leaderOrder.length||row.quorum!==(row.seats===4?3:5)||
      row.publicLaunch!==false||!amount(row.transitions)||!Array.isArray(row.requiredSignatures)||
      row.requiredSignatures.length!==2||row.requiredSignatures[0]!=='ML-DSA-65'||row.requiredSignatures[1]!=='SLH-DSA-SHA2-192f')
      throw Error('Unexpected validator configuration');
    return row;
  }
}

/** Explicit opt-in to the local Rust gateway. A timeout is an unknown outcome.
 * Reconcile the original IDs through receiptSummary() before retrying. */
export class NativeGateway extends NativeReader {
  constructor(pin:string,port=19780){super(pin,port)}
  submitVerified(head:NativeHead,signed:readonly Tx[]){return this[write](head,signed,false)}
  /** Explicit opt-in for the action allowlist. Requires a writable Build 23 gateway. */
  submitActions(head:NativeHead,signed:readonly Tx[]){return this[write](head,signed,true)}
}
