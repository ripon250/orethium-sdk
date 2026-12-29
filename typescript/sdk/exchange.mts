import type * as API from '../../sdk/index.mjs';
import type {connectExchange as Connect,DepositBlock} from '../../sdk/exchange.mjs';
type Exchange = Awaited<ReturnType<typeof Connect>>;
// Native Orethium adapter. The caller supplies its own durable, atomic sink.
import {isDeepStrictEqual} from 'node:util';
import {committee,genesisBlock,verifyCertificate,verifyBlockBody} from '../network/protocol.mjs';
import {createDevGenesis,validAddress,keyVersion,signTx,SUPPLY} from '../ledger/index.mjs';
import {authenticatedSigners} from '../ledger/signatures.mjs';
import {isHybrid} from '../ledger/envelope.mjs';
import {creditLegs} from '../services/connect.mjs';
import {resolvedTransactions} from '../services/settlements.mjs';

function check(value:unknown,msg:string):asserts value{if(!value)throw Error(msg)}
export async function connectExchange(node:API.Orethium,pin:string):Promise<Exchange>{
  check(typeof pin==='string'&&/^[a-f0-9]{64}$/.test(pin),'Pin a verified Orethium genesis hash');
  const {genesis,keys}=await node.request('committee');
  check(isDeepStrictEqual(genesis,createDevGenesis(genesis.treasury,keys)),'Unexpected allocation');
  const enrolled=committee(keys);
  check(genesisBlock(genesis,keys).hash===pin&&keys.every(k=>keyVersion(k)===4),'Committee or genesis mismatch');
  const network=genesis.network;
  const info=await node.network();
  const readOnly=info?.readOnly;
  check(typeof readOnly==='boolean'&&info.network===network&&info.genesis===pin&&info.validatorSuite===4,'Installation mismatch');
  async function verifiedBlock(height:number){
    const b=structuredClone(await node.block(height));
    check(b?.height===height,'Unexpected block height');
    verifyCertificate(enrolled,b);
    verifyBlockBody(b);
    if(height===1)check(b.prevHash===pin,'Unexpected genesis link');
    for(const tx of b.txs){
      check(tx.action.network===network && isHybrid(keyVersion(tx.publicKey)),
        'Wrong network or signature suite in exchange history');
    }
    await authenticatedSigners(b.txs);
    return b;
  }
  async function scan({cursor={height:0,hash:pin},addresses,symbols=['OTH'],confirmations=1,limit=100,commit}:Parameters<Exchange['scan']>[0]){
    check(Array.isArray(addresses)&&addresses.length>0&&addresses.every(validAddress),'Supply owned deposit addresses');
    check(Array.isArray(symbols)&&symbols.length>0&&symbols.every(s=>typeof s==='string'&&/^[A-Z][A-Z0-9]{1,11}$/.test(s)),'Specify approved assets');
    check(typeof commit==='function'&&Number.isSafeInteger(limit)&&limit>0&&limit<=1000,'Use a block sink and a bounded page');
    check(Number.isSafeInteger(confirmations)&&confirmations>0&&confirmations<=128,'Invalid confirmation count');
    check(Number.isSafeInteger(cursor.height)&&cursor.height>=0&&typeof cursor.hash==='string'&&/^[0-9a-f]{64}$/.test(cursor.hash),'Invalid checkpoint');
    if(!cursor.height)check(cursor.hash===pin,'Unexpected first checkpoint');
    // Snapshot the approved page and destination filters before reading from the node.
    const initial={height:cursor.height,hash:cursor.hash};
    const recipients=new Set(addresses),assets=new Set(symbols);
    const tip={...await node.status()};
    check(tip.network===network&&tip.connected!==false&&Number.isSafeInteger(tip.height)&&tip.height>=initial.height&&
      typeof tip.tip==='string'&&/^[0-9a-f]{64}$/.test(tip.tip),'Unavailable, wrong or stale source');
    if(readOnly)check(tip.connected===true&&tip.readOnly===true&&tip.genesis===pin,
      'Expected a connected reader on the pinned network');
    if(initial.height)check(tip.height-initial.height>=confirmations-1,'Source behind saved confirmation window');
    const end=Math.min(tip.height-confirmations+1,initial.height+limit);
    let parent=initial,count=0;
    if(parent.height){
      const previous=await verifiedBlock(parent.height);
      check(previous.hash===parent.hash,'Checkpoint changed');
    }
    const entries:DepositBlock[]=[];
    // Verify successors as well. Never accept a confirmation count solely from status.
    if(end>parent.height){
      for(let h=parent.height+1;h<=end+confirmations-1;h++){
        const b=await verifiedBlock(h);
        check(b.prevHash===parent.hash,'Non-contiguous block');
        parent={height:h,hash:b.hash};
        if(h<=end){
          // A scan cursor may fall inside a plan. Resolve and authenticate its
          // earlier parts before exposing any credits to the durable sink.
          const deliveries=await resolvedTransactions(b,verifiedBlock);
          const credits:API.Credit[]=[];
          for(const item of creditLegs(b,network,deliveries)){
            if(recipients.has(item.to)&&assets.has(item.symbol))credits.push(item);
          }
          entries.push({network,cursor:parent,credits});
        }
      }
    }
    // On the last page the certified successor must match the sampled head
    // before delivering even the first credit to the caller's durable sink.
    if(parent.height===tip.height)check(parent.hash===tip.tip,'Source tip differs from certified history');
    let saved=initial;
    for(const entry of entries){
      const next={...entry.cursor},length=entry.credits.length;
      await commit(entry);
      saved=next;count+=length;
    }
    return {network,cursor:saved,blocks:entries.length,credits:count};
  }
  // The custodian approves the address, amount, idempotency policy and nonce offline.
  // Preparing this packet has no network side effects and cannot sign a swap or contract.
  function withdrawal(wallet:API.Wallet,{nonce,to,amount,symbol='OTH',memo=''}:Parameters<Exchange['withdrawal']>[1]){
    check(!readOnly,'Use the full local node for withdrawals');
    check(validAddress(to)&&to!==wallet.address&&keyVersion(wallet.publicKey)===4,'Invalid withdrawal account or wallet');
    check(Number.isSafeInteger(nonce)&&nonce>=1&&Number.isSafeInteger(amount)&&amount>=1,'Use a positive nonce and integer units');
    check(typeof symbol==='string'&&/^[A-Z][A-Z0-9]{1,11}$/.test(symbol),'Invalid symbol');
    check(symbol!=='OTH'||amount<=SUPPLY,'Withdrawal exceeds the OTH supply');
    check(typeof memo==='string'&&memo.length<=120&&memo.isWellFormed()&&
      (memo===''||(symbol==='OTH'&&memo.trim().length>0&&!/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(memo))),
      'Use an empty memo or up to 120 printable characters for OTH');
    const action=symbol==='OTH'?{type:'transfer',network,to,amount,memo}:{type:'sendToken',network,to,amount,symbol};
    return signTx(wallet,nonce,action) as API.Tx;
  }
  return {network,scan,withdrawal};
}
