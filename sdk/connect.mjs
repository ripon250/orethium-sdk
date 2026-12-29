import {validAddress} from '../ledger/signatures.mjs';
import {SUPPLY} from '../ledger/emission.mjs';
import {validName} from '../ledger/registry.mjs';
import {readRequest,sealMemo as sealPortableMemo} from '../web/portable.js';
export {openMemo} from '../web/portable.js';

// Keep the reviewed installation in SDK actions. Orethium.prepare checks it
// against the connected node before either wallet signature is produced.
export async function sealMemo(text,{network,from,to}){
  if(!validAddress(from)||!validAddress(to))throw Error('Invalid OTH note address');
  const {key,action}=await sealPortableMemo(text,{network,from,to});
  return {key,action:{...action,network}};
}
// Read-only projection. Applications must present the amounts, fee caps,
// expiry and network to the user before requesting a signature.
export async function routeQuote(client,{network,symbol,outputSymbol,amount,slippageBps,ttlSeconds=60}) {
  if(typeof network!=='string'||!/^[a-f0-9]{64}$/.test(network)||symbol===outputSymbol||
      ![symbol,outputSymbol].every(k=>typeof k==='string'&&/^[A-Z][A-Z0-9]{1,11}$/.test(k)&&k!=='OTH')||
      !Number.isSafeInteger(amount)||amount<1||!Number.isInteger(slippageBps)||slippageBps<0||slippageBps>1000||
      !Number.isInteger(ttlSeconds)||ttlSeconds<5||ttlSeconds>300)throw Error('Invalid route inputs');
  const quote=await client.rpc('oth_route',{symbol,outputSymbol,amount,slippageBps,ttlSeconds});
  const a=quote?.action, now=Date.now();
  const floor=n=>Number((BigInt(n)*BigInt(10000-slippageBps)+9999n)/10000n);
  if(quote?.network!==network||quote.input!==symbol||quote.output!==outputSymbol||
      quote.slippageBps!==slippageBps||quote.lpFeeBps!==30||
      ![quote.out,quote.bridge].every(n=>Number.isSafeInteger(n)&&n>0)||
      ![quote.buyCreatorFee,quote.sellCreatorFee].every(n=>Number.isSafeInteger(n)&&n>=0)||
      a?.type!=='swapRoute'||Object.keys(a).length!==10||a.network!==network||a.symbol!==symbol||
      a.outputSymbol!==outputSymbol||a.amount!==amount||a.minBridge!==floor(quote.bridge)||a.minOut!==floor(quote.out)||
      ![a.buyFeeCap,a.sellFeeCap].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=5000)||
      !Number.isSafeInteger(a.expiresAt)||a.expiresAt<=now||a.expiresAt>now+ttlSeconds*1000)
    throw Error('Unmatched or expired route quote');
  const charge=(n,cap)=>n*BigInt(cap)/100000n;
  if(charge(BigInt(quote.bridge)+BigInt(quote.sellCreatorFee),a.sellFeeCap)!==BigInt(quote.sellCreatorFee) ||
     charge(BigInt(quote.bridge),a.buyFeeCap)!==BigInt(quote.buyCreatorFee))
    throw Error('Mismatched creator fee');
  return quote;
}
export function requestPayment({network,to,amount,reference,expiresAt}){
  const packet={format:'OTH-PAY-1',network,to,amount,reference,expiresAt};
  readRequest(packet,network,validAddress);
  return packet;
}
export function reviewPayment(packet,network){
  return {...readRequest(packet,network,validAddress),network};
}
// The signature must bind the exact resolution. Never resolve twice during submission.
export function payResolvedName(record,amount,network){
  const {network:resolved,name,owner,revision,until}=record??{};
  if(typeof network!=='string'||!/^[a-f0-9]{64}$/.test(network)||resolved!==network||
     !validName(name)||!validAddress(owner)||!Number.isSafeInteger(amount)||amount<1||amount>SUPPLY||
     typeof revision!=='string'||!/^[A-F0-9]{64}$/.test(revision)||!Number.isSafeInteger(until)||until<=Date.now())
    throw Error('Invalid or expired resolution');
  return {type:'sendName',network,name,revision,to:owner,amount};
}
