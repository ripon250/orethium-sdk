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
  async #request(method:string,params:string[]=[]){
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
  async head():Promise<NativeHead>{return (await this.#request('oth_getHead')).head}
  async account(address:string):Promise<{head:NativeHead;account:NativeAccount}> {
    const row=await this.#request('oth_getAccount',[address]);
    const a=row.account;
    if(!a||a.address!==address||![a.balance,a.staked,a.nonce,a.mined,a.rewards].every(amount))throw Error('Invalid account response');
    return row;
  }
  async supply():Promise<{head:NativeHead;supply:NativeSupply}>{
    const row=await this.#request('oth_getSupply');
    const s=row.supply;
    if(!s||s.cap!==1_000_000_000_000_000||s.decimals!==6||!amount(s.issued)||s.issued>s.cap)
      throw Error('Invalid supply response');
    return row;
  }
}
