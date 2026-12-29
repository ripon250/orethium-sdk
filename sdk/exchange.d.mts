import type {Orethium,Address,Wallet,Tx,Credit} from './index.mjs';
export type Checkpoint={height:number;hash:string};
export type DepositBlock={network:string;cursor:Checkpoint;credits:Credit[]};
export function connectExchange(node:Orethium,pin:string):Promise<{
  network:string;
  scan(options:{cursor?:Checkpoint;addresses:Address[];symbols?:string[];confirmations?:number;limit?:number;commit:(entry:DepositBlock)=>void|Promise<void>}):Promise<{network:string;cursor:Checkpoint;blocks:number;credits:number}>;
  withdrawal(wallet:Wallet,options:{nonce:number;to:Address;amount:number;symbol?:string;memo?:string}):Tx;
}>;
