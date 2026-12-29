import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtempDisposableSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Orethium,generateFastWallet,signTx} from './index.mjs';
import {start} from '../server.mjs';
import {startReader} from '../services/reader.mjs';
import {packBlock,unpackBlock,blockType} from '../services/compact10.mjs';
import {certifiedBlock,verifyArchive,compactSource} from './light10.mjs';
import {createDevGenesis} from '../ledger/index.mjs';
import {FAST,envelopeSigner} from '../ledger/envelope.mjs';
import {buildBlock,voteBytes,genesisBlock} from '../network/protocol.mjs';

const id=()=>randomBytes(32).toString('hex');
function mutate(text,index){
  const b=Buffer.from(text,'base64');b[index]^=1;return b.toString('base64');
}

test('compact historical verification checks both signature components even on an independently certified body',async()=>{
  const wallets=Array.from({length:4},()=>generateFastWallet()),keys=wallets.map(w=>w.publicKey);
  const genesis=createDevGenesis(generateFastWallet().address,keys),parent=genesisBlock(genesis,keys);
  const signers=wallets.slice(0,3).map(w=>envelopeSigner(FAST,w.publicKey,w.privateKey));
  const pay=signTx(wallets[0],1,{type:'transfer',to:wallets[1].address,amount:42,network:genesis.network});
  const settings={pin:parent.hash,committeeData:{keys,genesis},height:1};
  for(const offset of [51,5000]){
    const bad={...pay,signature:mutate(pay.signature,offset)};
    // Only this test signs a synthetic invalid block. No funds or live committee involved.
    const {block}=buildBlock(parent,genesis,[bad],1,s=>s);
    const votes=signers.map((key,i)=>({id:i+1,signature:key.sign(voteBytes(i+1,block.hash))}));
    await assert.rejects(verifyArchive({...settings,frame:packBlock({...block,votes})}),/signature/);
  }
});

test('compact replay and historical reads switch to a pinned backup on invalid votes and disconnected sources',async()=>{
  const temp=mkdtempDisposableSync(join(tmpdir(),'oth-compact-'));
  let app,reader,primary;
  try{
    app=await start({dir:temp.path,password:id(),port:0,hybridValidators:4});
    const node=new Orethium(app.url);
    const payer=generateFastWallet(),recipient=generateFastWallet();
    await node.faucet(payer.address);
    const payment={type:'transfer',to:recipient.address,amount:10};
    await node.send(payer,payment,payment,payment);
    const pin=(await node.block(0)).hash;
    const committeeData=await node.request('committee');
    const block=await node.block(2);
    const frame=packBlock(block);
    const parsed=unpackBlock(frame);
    assert.deepEqual(parsed,block);
    assert(frame.length<Buffer.byteLength(JSON.stringify(block))*.76);
    assert.deepEqual(await compactSource(app.url).archive(2),frame);
    const settings={pin,height:2,committeeData,frame};
    const validated=await verifyArchive({...settings,expectedHash:block.hash,previousHash:(await node.block(1)).hash});
    assert.equal(validated.block.txs.length,3);
    console.log(JSON.stringify({jsonBytes:validated.jsonBytes,wireBytes:validated.wireBytes,transactions:3,votes:block.votes.length}));
    const damaged=structuredClone(block);
    damaged.votes[0].signature=mutate(damaged.votes[0].signature,5000);
    await assert.rejects(verifyArchive({...settings,frame:packBlock(damaged)}),/vote/);
    damaged.votes[0]={...damaged.votes[1]};
    await assert.rejects(verifyArchive({...settings,frame:packBlock(damaged)}),/duplicate/);
    await assert.rejects(verifyArchive({...settings,pin:id()}),/pin/);
    await assert.rejects(verifyArchive({...settings,previousHash:id()}),/Previous/);
    await assert.rejects(verifyArchive({...settings,expectedHash:id()}),/Expected/);
    await assert.rejects(verifyArchive({...settings,height:1}),/height/);
    for(const f of [frame.subarray(0,7),frame.subarray(0,-1),Buffer.concat([frame,Buffer.from([0])])])
      assert.throws(()=>unpackBlock(f));
    const altered=Buffer.from(frame);
    const index=altered.indexOf(Buffer.from('"publicKey":-1'));
    assert(index>0);
    altered[index+13]=57;
    assert.throws(()=>unpackBlock(altered),/reference/);
    for(const origin of ['https://localhost:21941','http://192.0.2.1:21941','http://127.0.0.1:21941/other'])
      assert.throws(()=>compactSource(origin));
    for(const [h,code] of [['00',400],['2.1',400],['3',404]])
      assert.equal((await fetch(app.url+'/api/compact/'+h)).status,code);
    assert.equal((await fetch(app.url+'/api/compact/2',{headers:{origin:'https://example.invalid'}})).status,403);

    let online=true;
    primary=createServer(async(req,res)=>{
      if(req.url==='/api/compact/2'){
        res.writeHead(200,{'Content-Type':blockType});
        return res.end(packBlock(damaged));
      }
      if(req.url==='/api/status'&&!online){
        res.writeHead(503);return res.end();
      }
      const upstream=await fetch(app.url+req.url);
      res.writeHead(upstream.status,{'Content-Type':upstream.headers.get('content-type')});
      res.end(Buffer.from(await upstream.arrayBuffer()));
    });
    primary.listen(0,'127.0.0.1');await once(primary,'listening');
    const bound=primary.address();
    assert(bound && typeof bound !== 'string');
    const origin='http://127.0.0.1:'+bound.port;
    reader=await startReader({url:origin,pin,port:0,fallbacks:[app.url],pollMs:60000});
    assert.equal(reader.status().sourceIndex,1);
    assert.equal(reader.status().tip,block.hash);
    const read=await certifiedBlock({origins:[origin,reader.url],pin,height:2});
    assert.equal(read.retries,1);
    assert.deepEqual(read.block,block);
    const first=await certifiedBlock({origins:[app.url],pin,height:0});
    assert.equal(first.block.hash,pin);
    await assert.rejects(certifiedBlock({origins:[reader.url],pin:id(),height:2}),/No source/);
    online=false;
    await node.send(payer,payment);
    await reader.sync();
    assert.equal(reader.status().height,3);
    assert.equal(reader.status().sourceIndex,1);
    online=true;
    await reader.sync();
    assert.equal(reader.status().sourceIndex,0);
  }finally{primary?.close();await reader?.close();await app?.close();temp.remove()}
});
