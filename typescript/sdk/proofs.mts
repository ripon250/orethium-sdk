import type * as API from '../../sdk/index.mjs';
type Template = API.Challenge | Omit<API.Proof,'signature'>;
type Login = API.Challenge & {signature:string};
import { proofBytes, statement, checkAttachment } from '../web/proof-format.js';
import { addressFromPublicKey, keyVersion } from '../ledger/signatures.mjs';
import { envelopeSigner, HybridVerifier, isHybrid } from '../ledger/envelope.mjs';
function signer(packet:Template){
  const tag=keyVersion(packet.publicKey);
  if(!isHybrid(tag)||addressFromPublicKey(packet.publicKey)!==packet.address)throw Error('Expected matching hybrid wallet');
  return tag;
}
async function sign<T extends Template>(wallet:API.Wallet,packet:T,context:API.Context,login:boolean):Promise<T & {signature:string}>{
  const bytes=proofBytes(packet,context,login,false);
  const provider=envelopeSigner(signer(packet),packet.publicKey,wallet.privateKey);
  return {...packet,signature:await provider.signAsync(bytes)};
}
export function signLogin(wallet:API.Wallet,request:API.Challenge,context:API.Context){
  const packet=structuredClone(request);
  if(packet.address!==wallet.address||packet.publicKey!==wallet.publicKey||Date.now()<packet.createdAt||
     Date.now()-packet.createdAt>=120000)throw Error('Wrong wallet or expired challenge');
  return sign(wallet,packet,context,true);
}
export async function createProof(wallet:API.Wallet,input:Parameters<typeof API.createProof>[1],context:API.Context){
  const signer={...wallet},scope={...context};
  return sign(signer,await statement(signer,input,scope),scope,false);
}
async function check(packet:Login|API.Proof,context:API.Context,login:boolean):ReturnType<typeof API.verifyProof>{
  const bytes=proofBytes(packet,context,login);
  signer(packet);
  const signature=Buffer.from(packet.signature,'base64');
  const key=new HybridVerifier(Buffer.from(packet.publicKey,'base64'));
  if(signature.toString('base64')!==packet.signature||!await key.verifyAsync(bytes,signature))throw Error('Invalid proof signature');
  return {verified:true,address:packet.address};
}
export function verifyLogin(packet:Login,context:API.Context){return check(packet,context,true)}
export async function verifyProof(input:API.Proof,file:Blob|null,context:API.Context){
  const packet=structuredClone(input),scope={...context};
  await checkAttachment(packet,file);
  return check(packet,scope,false);
}
