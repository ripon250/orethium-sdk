// Projections used while iterating signed state. The ledger checks the
// complete shape and invariants before accepting externally supplied data.
export interface Delegation { active:number; amount:number }
export interface Multisig { balance:number }
export interface Account extends Multisig {
  staked:number; rewards:number; mined:number; delegations?:Record<string,Delegation>;
  controller:string; guardians:string[]; requireHybrid:boolean;
  recovery?:{ballots:Record<string,string>,readyAt:number,newKey:string};
  pendingBatch?:{id:string,until:number};
  shield?:{contacts:Record<string,number>,standby?:{backup:string,id:string,createdAt:number,readyAt:number|null},restricted:boolean,exit?:{id:string,readyAt:number},incident?:{id:string,endsAt:number,claimAt:number,vetoed:boolean}};
}
export interface Name {owner:string; until:number}
export interface Nft {owner:string}
export interface Certificate {digest:string}
export interface Lock extends Nft {amount:number;createdAt:number;unlockAt:number}
export interface Token {
  symbol:string; balances:Record<string,number>; supply:number; locks:Record<string,Lock>;
  allowances?:Record<string,Record<string,{revoked:boolean,amount:number,expiresAt:number}>>;
  feePolicy?:{mode:string}; holderSnapshot:Record<string,number>; feeVault:number; lastPayout:{height:number,total:number,recipients:number};
}
export interface Pool extends Nft {oth:number; token:number; positions?:{total:number,balances:Record<string,number>}}
export interface Change {terms?:{rule:string,amount:number,to:string};settled:boolean}
export interface Order { maker:string;symbol:string;token:number;oth:number;maxCreatorFeeMilliPct:number;side:string;expiresAt:number }
interface ValueTransfer {id:string;from:string;to:string;amount:number;createdAt:number}
export interface Stream extends ValueTransfer {startsAt:number;cliffAt:number;endsAt:number;claimed:number;symbol:string;lastClaim:number;lastClaimAt:number}
interface Release {id:string;amount:number;at:number}
export interface Milestone extends ValueTransfer {stages:number;expiresAt:number;releases:Release[];refund:Release|null}
export interface Safe extends Nft,Multisig { id:string;key:string; amount:number;createdAt:number }
export interface Payment {status:string;expiresAt:number;approvals:string[]}
export interface Grant extends Nft {revoked:boolean;periodMs:number;expiresAt:number;startsAt:number;period:number;spent:number}
export interface Sponsorship {sponsor:string;revoked:boolean}
interface Settled extends ValueTransfer {status:string;settlement:string;settledAt:number}
export interface ShieldSend extends Settled {releaseAt:number}
export interface Escrow extends Settled {unlockAt:number;expiresAt:number}
interface Roster {previous?:{sequence:number};network:string;members:{apiPort:number,publicKey:string}[]}
export interface PublicReply {
  genesis:{validatorKeys:string[],network:string}; keys:string[]; generation:number; meta?:unknown; lineage?:object;
  pin:string;validatorSuite:number;apiHost:string;apiPort:number;ready:boolean;quorum:number;
  lastSync:number;id:number;identity:string;links:number[];hash:string;tip:string;network:string;
  height:number;connected:boolean;transitions:{proposal:Roster}[];origin:Roster;
}
