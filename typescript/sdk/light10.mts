import type * as API from '../../sdk/index.mjs';
type Enrollment = {genesis:API.LedgerState & {profile?:string};keys:string[];generation?:number;pin?:string};
type Successor = {previous:{height:number;sequence:number};genesisHash:string;network:string;members:{publicKey:string}[]};
type Lineage = {transitions:{proposal:Successor}[]};
type Handoff = {planPin?:string;lineage?:Lineage};
type History = {metadata:Enrollment;first:API.Block;past:{keys:string[];lastHeight:number}[];hashes:string[]};
type Query = {pin:string;height:number;expectedHash?:string;previousHash?:string};
// Historical inclusion with suite-04 validators and explicit handoff proofs.
// This SDK never signs, submits transactions or exchanges session credentials.
import {isDeepStrictEqual} from 'node:util';
import {check,genesisBlock,committee,verifyCertificate,verifyBlockBody} from '../network/protocol.mjs';
import {createDevGenesis} from '../ledger/index.mjs';
import {authenticatedSigners,keyVersion} from '../ledger/signatures.mjs';
import {isHybrid,FAST} from '../ledger/envelope.mjs';
import {unpackBlock,blockType,maxFrame} from '../services/compact10.mjs';

const digest:(x:unknown)=>boolean=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const heightOK:(n:number)=>boolean=n=>Number.isSafeInteger(n)&&n>=0&&n<1e15&&!Object.is(n,-0);
const verifiedHistory=new WeakMap<Enrollment,History>();
async function load<T>(url:string,type:string,limit:number):Promise<T>{
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!response.ok||response.headers.get('content-type')?.split(';')[0]!==type||
      Number(response.headers.get('content-length'))>limit){
    await response.body?.cancel();
    throw Error('Unavailable read service or unexpected format');
  }
  let length=0;
  const chunks=[];
  for await(const chunk of response.body!){
    length+=chunk.length;
    check(length<=limit,'Read response over limit');
    chunks.push(chunk);
  }
  const frame=Buffer.concat(chunks);
  return type===blockType?frame as T:JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(frame));
}

export function compactSource(origin:string){
  check(typeof origin==='string'&&/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(origin)&&
    new URL(origin).origin===origin&&new URL(origin).port!=='0','Use an explicit loopback RPC port');
  const base=origin+'/api/';
  const archive:(height:number)=>Promise<Buffer>=height=>{
    check(heightOK(height),'Invalid block height');
    return load<Buffer>(base+'compact/'+height,blockType,maxFrame);
  };
  const metadata=()=>load<Enrollment>(base+'committee','application/json',256*1024);
  return Object.freeze({
    request(name:string){
      check(name==='committee','Read-only source');
      return metadata();
    },
    async committee(pin:string,{planPin=undefined,lineage=undefined}:Handoff={}){
      const data=await metadata();
      if(data.generation||planPin!==undefined||lineage!==undefined){
        const until=handoffHeight(data,pin,planPin,lineage);
        const blocks=[];
        let remaining=256*1024*1024;
        for(let h=1;h<=until;h++){
          const block=unpackBlock(await archive(h));
          remaining-=Buffer.byteLength(JSON.stringify(block));
          check(remaining>=0,'Handoff history exceeds the local replay bound');
          blocks.push(block);
        }
        return verifyHandoff({data,pin,planPin,lineage,blocks});
      }
      pinnedCommittee(data,pin);
      return data;
    },
    status:()=>load(base+'status','application/json',256*1024),
    archive,block:async h=>unpackBlock(await archive(h))
  } satisfies {block:(height:number)=>Promise<API.Block>;[entry:string]:unknown});
}

export function pinnedCommittee(data:Enrollment,pin:string){
  const history=verifiedHistory.get(data);
  if(history){
    check(history.first.hash===pin&&isDeepStrictEqual(data,history.metadata),'Incorrect pin or changed committee');
    return {group:committee(history.metadata.keys),first:structuredClone(history.first)};
  }
  check(!data.generation,'Supply an independently approved handoff pin and lineage');
  const {genesis,keys}=data;
  check(digest(pin)&&Array.isArray(keys)&&[4,7].includes(keys.length),'Expected genesis pin and committee');
  const group=committee(keys);
  check(keys.every(key=>keyVersion(key)===FAST),'Reader requires a suite 04 committee');
  check(isDeepStrictEqual(createDevGenesis(genesis.treasury,keys),genesis),'Unexpected allocation');
  const first=genesisBlock(genesis,keys);
  check(first.hash===pin,'Incorrect genesis pin');
  return {group,first};
}

export function handoffHeight(data:Enrollment,pin:string,planPin:string|undefined,lineage:Lineage|undefined){
  const {genesis,keys,generation}=data;
  const active=lineage?.transitions?.at(-1)?.proposal;
  const until=active?.previous?.height!;
  check(digest(planPin)&&data.pin===planPin&&Number.isSafeInteger(generation)&&generation!>0&&
    Array.isArray(lineage?.transitions)&&generation===lineage.transitions.length&&
    active?.previous?.sequence===generation&&heightOK(until)&&until>0&&until<=10000,
    'Supply the approved handoff pin, generation and lineage');
  check(Buffer.byteLength(JSON.stringify(lineage))<=16*1024*1024,'Handoff lineage exceeds 16 MiB');
  pinnedCommittee({genesis,keys:genesis.validatorKeys},pin);
  check(active!.genesisHash===pin&&active!.network===genesis.network&&
    Array.isArray(keys)&&keys.length===genesis.validatorKeys.length&&
    active!.members.length===keys.length&&active!.members.every((m,i)=>m.publicKey===keys[i]),
    'Inconsistent successor enrollment');
  return until;
}

// The caller supplies the signed operator manifest out of band. HTTP committee
// metadata alone can never authorize a replacement. An offline client can pass
// the complete prefix through this function before calling verifyArchive.
export async function verifyHandoff({data,pin,planPin,lineage,blocks}:Handoff & {data:Enrollment;pin:string;blocks:API.Block[]}){
  const {replayArchive}=await import('../network/operator-handoff.mjs');
  const until=handoffHeight(data,pin,planPin,lineage);
  check(Array.isArray(blocks)&&blocks.length===until,'Incomplete handoff prefix');
  const view=replayArchive({...lineage,blocks},planPin);
  check(view.first.hash===pin&&view.state.activePlan===planPin&&
    isDeepStrictEqual(view.state.validatorKeys,data.keys),'Incorrect handoff anchor');
  const result=structuredClone(data);
  verifiedHistory.set(result,{metadata:structuredClone(result),first:view.first,past:view.state.pastCommittees,
    hashes:[pin,...blocks.map(b=>b.hash)]});
  return result;
}

export async function verifyArchive({pin,height,committeeData,frame,previousHash=undefined,expectedHash=undefined}:Query & {committeeData:Enrollment;frame:Buffer}){
  check(heightOK(height),'Invalid block height');
  const {group,first}=pinnedCommittee(committeeData,pin);
  const {network}=committeeData.genesis;
  const block:API.Block=unpackBlock(frame);
  check(block.height===height,'Different block height');
  if(expectedHash!==undefined)check(digest(expectedHash)&&block.hash===expectedHash,'Expected block hash mismatch');
  if(previousHash!==undefined)check(digest(previousHash)&&block.prevHash===previousHash,'Previous hash mismatch');
  if(!height){
    check(isDeepStrictEqual(block,first),'Unexpected genesis');
  }else{
    if(height===1)check(block.prevHash===pin,'Unexpected parent of first block');
    const history=verifiedHistory.get(committeeData);
    const previous=history?.past.find(p=>height<=p.lastHeight);
    if(history&&height<history.hashes.length)check(block.hash===history.hashes[height],'Inconsistent handoff prefix');
    if(history&&height===history.hashes.length)check(block.prevHash===history.hashes.at(-1),'Incorrect successor parent');
    verifyCertificate(previous?committee(previous.keys):group,block);
    verifyBlockBody(block);
    check(Buffer.byteLength(JSON.stringify(block.txs))<=3*1024*1024,'Oversized transaction list');
    for(const tx of block.txs)check(tx.action?.network===network&&isHybrid(keyVersion(tx.publicKey)),
      'Wrong network or nonhybrid transaction');
    await authenticatedSigners(block.txs);
  }
  return {block,network,genesis:pin,wireBytes:frame.length,jsonBytes:Buffer.byteLength(JSON.stringify(block))};
}

// Retry the whole read with the next configured source after transport,
// parsing, committee, signature, pinned hash or certificate failure.
export async function certifiedBlock({origins,pin,height,previousHash=undefined,expectedHash=undefined,
  planPin=undefined,lineage=undefined}:Query & Handoff & {origins:string[]}){
  check(Array.isArray(origins)&&origins.length>0&&origins.length<=5&&new Set(origins).size===origins.length,
    'Supply one to five distinct reader origins');
  check(digest(pin)&&heightOK(height),'Invalid pin or height');
  const sources=origins.map(compactSource);
  const failures=[];
  for(const [index,source] of sources.entries()){
    try{
      const committeeData=await source.committee(pin,{planPin,lineage});
      const frame=await source.archive(height);
      const result=await verifyArchive({pin,committeeData,frame,height,previousHash,expectedHash});
      return {...result,origin:origins[index],retries:index,frame,committeeData};
    }catch(error){failures.push(error)}
  }
  throw new AggregateError(failures,'No source supplied the requested certified block');
}
