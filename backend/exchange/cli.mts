import {readFileSync,statSync} from 'node:fs';
import {setTimeout as sleep} from 'node:timers/promises';
import {Orethium} from '../sdk/index.mjs';
import {createIndex,openIndex} from './index.mjs';

function number(input:string) {
  if (!/^(?:0|[1-9][0-9]{0,15})$/.test(input) || !Number.isSafeInteger(Number(input)))
    throw Error('Expected an unsigned decimal integer');
  return Number(input);
}
function reader() {
  const url=process.env.OTH_EXCHANGE_READER??'http://127.0.0.1:19749';
  if (!/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(url) || Number(url.split(':')[2])>65535)
    throw Error('Use a loopback read replica URL with an explicit port');
  return new Orethium(url);
}
function print(obj:unknown) { console.log(JSON.stringify(obj)) }
async function follow(index:ReturnType<typeof openIndex>,node:Orethium) {
  const stop=new AbortController();
  const done=()=>stop.abort();
  process.once('SIGINT',done);
  process.once('SIGTERM',done);
  try {
    let initial=true;
    while (!stop.signal.aborted) {
      const result=await index.sync(node);
      if (initial || result.blocks) print(result);
      initial=false;
      if (result.blocks<32 && !stop.signal.aborted) {
        try { await sleep(2000,undefined,{signal:stop.signal}) }
        catch(error) { if (!stop.signal.aborted) throw error }
      }
    }
  } finally {
    process.off('SIGINT',done);
    process.off('SIGTERM',done);
  }
}

/** @param {string[]} argv */
async function main(argv:string[]) {
  const [action,policyPath,file,...args]=argv;
  const max:Record<string,number>={init:0,sync:1,follow:0,verify:0,history:2,balances:0};
  if (!Object.hasOwn(max,action) || !policyPath || !file || args.length>max[action])
    throw Error('Usage: node exchange/cli.mjs init|sync|follow|verify|history|balances <policy.json> <index.sqlite> [page arguments]. See exchange/README.md');
  const info=statSync(policyPath);
  if (!info.isFile() || info.size>2097152) throw Error('Expected a policy file up to 2 MiB');
  let config;
  try { config=JSON.parse(readFileSync(policyPath,'utf8').replace(/^\uFEFF/,'')) }
  catch { throw Error('Cannot read the deposit policy JSON') }
  if (action==='init') return print(await createIndex(file,config,reader()));
  const index=openIndex(file,config,{readOnly:!['sync','follow'].includes(action)});
  try {
    switch (action) {
      case 'sync': return print(await index.sync(reader(),...args.map(number)));
      case 'follow': return await follow(index,reader());
      case 'verify': return print(await index.verify(reader()));
      case 'balances': return print(index.balances());
      case 'history': {
        const [after,limit]=args.map(number);
        return print(index.history({after,limit}));
      }
    }
  } finally { index.close() }
}
try { await main(process.argv.slice(2)) }
catch(error) { console.error(error instanceof Error?error.message:String(error)); process.exitCode=1 }
