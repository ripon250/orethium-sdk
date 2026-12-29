// The serialized state uses plain objects. Optional maps are allocated on the
// first operation so replay preserves the exact bytes of earlier states.
export type Table<T> = Record<string,T>;
export type Action = {type:string; network?:string} & Table<unknown>;
export interface Transaction {
  chainId:string; from:string; publicKey:string; nonce:number; id:string; signature:string; action:Action;
}
export interface Delegation { active:number; amount:number }
export interface Multisig {id:string; creator:string; members:string[]; threshold:number; balance:number}
export interface Shield {
  contacts:Table<number>; restricted:boolean;
  exit:{id:string; readyAt:number}|null;
  standby:{backup:string; id:string; createdAt:number; readyAt:number|null}|null;
  incident:{id:string; endsAt:number; claimAt:number; vetoed:boolean}|null;
}
export interface Account {
  balance:number; nonce:number; day:number; spentToday:number; dailyLimit:number;
  staked:number; rewards?:number; mined?:number; delegations?:Table<Delegation>;
  controller:string|null; guardians:string[]; threshold:number; requireHybrid?:boolean; requireFast?:boolean;
  pendingLimit:{readyAt:number;amount:number}|null;
  rotation?:{newKey:string;expiresAt:number}|null;
  recovery:{ballots:Table<string>;approvals:string[];readyAt:number|null;newKey:string}|null;
  pendingBatch?:Batch; shield?:Shield; paidRequests?:Table<string>; settledInvoices?:Table<string>;
  lastNoteHeight?:number; publishing?:{window:number;bytes:number;posts:number};
}
export interface Name {owner:string; until:number; revision:string; offer:{to:string;until:number}|null}
export interface Nft {owner:string; id:string; creator:string; name:string; uri:string}
export interface Certificate {
  issuer:string; height:number; createdAt:number; title:string; digest:string; size:number; kind:string;
  version:number; previous:string|null; next:string|null; revokedAt:number|null;
}
export interface Lock {owner:string;amount:number;createdAt:number;unlockAt:number}
export interface Allowance {revision:number; limit:number; remaining:number; startsAt:number; expiresAt:number; revoked:boolean}
export type FeePolicy = {mode:'creator'|'holders';charity?:never}
  | {mode:'charity';charity:string;name?:string}
  | {mode:'split';shares:{address:string;bps:number}[]};
export interface Token {
  symbol:string; name:string; owner:string; balances:Table<number>; supply:number; locks?:Table<Lock>;
  initialSupply?:number; burned?:number; profile:Table<string>; allowances?:Table<Table<Allowance>>;
  tiered:boolean; creatorFeeBps:number; creatorFees:number; feePolicy:FeePolicy; feePaid:Table<number>;
  holderSnapshot:Table<number>; feeVault:number;
  lastPayout:{height:number;total:number;recipients:number;txId?:string}|null;
  lastFee:{height:number;txId:string;amount:number;feeMilliPct:number}|null;
}
export interface Pool {
  symbol:string; owner:string; oth:number; token:number; positions?:{total:number;balances:Table<number>};
  feeBps:number; creatorFeeBps:number; tiered:boolean; supply:number;
}
export type Terms = {rule:'escrow-grant-v1';amount:number;to:string;role?:string;evidence?:string}
  | {rule:'payout-limit-v1';before:number;after:number} | {rule:'adaptive-mining-v1'};
export interface Change {
  author:string; height:number; title:string; summary:string; category:string; digest:string;
  closes:number; reviewAt:number; weights:Table<number>; total:number; ballots:Table<boolean>; yes:number; no:number;
  terms?:Terms; settled?:{id:string;height:number;outcome:string};
}
export interface Order {
  maker:string;symbol:string;token:number;oth:number;maxCreatorFeeMilliPct:number;side:string;expiresAt:number;height:number;
}
interface ValueTransfer {id:string;from:string;to:string;amount:number;createdAt:number}
export interface Funding extends ValueTransfer {reference:string}
export interface Stream extends Funding {
  startsAt:number;cliffAt:number;endsAt:number;claimed:number;symbol:string;lastClaim:string|null;lastClaimAt:number|null;
}
interface Release {id:string;amount:number;at:number}
export interface Milestone extends Funding {stages:number;expiresAt:number;releases:Release[];refund:Release|null}
export interface Safe {owner:string;balance:number;id:string;key:string;amount:number;createdAt:number}
export interface Payment {
  id:string;vault:string;proposer:string;to:string;amount:number;signers:string[];status:string;expiresAt:number;approvals:string[];
}
export interface Grant {
  id:string;owner:string;agent:string;to:string;limit:number;totalSpent:number;
  revoked:boolean;periodMs:number;expiresAt:number;startsAt:number;period:number;spent:number;
}
export interface Sponsorship {
  id:string;sponsor:string;beneficiary:string;revoked:boolean;limit:number;spent:number;expiresAt:number;
}
interface Settled extends ValueTransfer {status:string;settlement:string|null;settledAt:number|null}
export interface ShieldSend extends Settled {releaseAt:number}
export interface Escrow extends Settled {unlockAt:number;expiresAt:number}
export interface Validator {
  id:number; address:string; selfStake:number; delegated:number; active:number; rewards:number; score:number; slashed:number;
}
export interface Economy {
  mined:number; startedAt:number|null; epochLength:number; epoch:number; epochReward:number; reserve:number;
  distributed:number; claimed:number; fee:number; fees:number; validators:Validator[];
  evidence:Table<{validator:number;height:number;penalty:number;reporter:string;hashes:string[]}>;
  participation?:{start:number|null;members:number[];anchor:string};
}
export interface Proposal {id:string;title:string;author:string;yes:number;no:number;votes:Table<boolean>;endsAt:number}
interface NetworkState {
  network:string; validatorKeys:string[]; economy:Economy;
  multisigs:Table<Multisig>; payments:Table<Payment>; sponsorships:Table<Sponsorship>;
}
interface BaseState {
  chainId:string; treasury:string; supply:number; issued:number; height:number; timestamp:number;
  accounts:Table<Account>; tokens:Table<Token>; nfts:Table<Nft>; pools:Table<Pool>; proposals:Table<Proposal>; grants:Table<Grant>;
  contracts:import('./runtime/index.mjs').Contracts;
  profile?:'testnet'; activePlan?:string; pastCommittees?:{lastHeight:number;keys:string[]}[];
  payoutUpgrade?:{id:string;height:number}; difficulty?:{bits:number;claims:number;startedAt:number;startsEpoch:number};
  safes?:Table<Safe>; escrows?:Table<Escrow>; shieldSends?:Table<ShieldSend>; changes?:Table<Change>;
  names?:Table<Name>; certificates?:Table<Certificate>; streams?:Table<Stream>; milestones?:Table<Milestone>;
  limitOrders?:Table<Order>;
}
export type DevState = BaseState & NetworkState;
export type InitialState = BaseState & Partial<NetworkState>;
export type LedgerState = DevState | (BaseState & {[K in keyof NetworkState]?:never});
export interface Held {oth:number; tokens:Table<number>}
export type Credit = (address:string,units:number)=>void;
export type Assert = (condition:unknown,message:string)=>asserts condition;
export interface TransferJob {
  snapshot:LedgerState; txs:(Transaction & {action:Instruction<'transfer'>})[]; height:number; timestamp:number;
}
export interface Ops {
  fields:(a:{type:string},required:string[],optional?:string[])=>void;
  text:(value:string,length:number,label:string)=>void;
  debit:(acc:Account,amount:number)=>void;
  account:(state:LedgerState,address:string)=>Account;
  debitToken:(token:Token,address:string,units:number)=>void;
  creditToken:(token:Token,address:string,units:number)=>void;
  move:(state:LedgerState,from:string,to:string,amount:number)=>void;
  changeController:(state:LedgerState,owner:string,replacement:string,version:number)=>void;
  isGuardianKey:(state:LedgerState,owner:Account,key:string)=>boolean;
  quoteDetails:(pool:Pool,side:string,units:number)=>{poolIn:number;poolOut:number;creatorFee:number;out:number;feeMilliPct:number};
}
export type PaymentAction = Instruction<'transfer'|'multiTransfer'>;
export interface Batch {
  plan:string;parts:number;type:string;until:number;signer:string;version:number;height:number;total:number;
  items:{id:string;action:PaymentAction}[];
}
export type AtomicOps = Pick<Ops,'text'|'fields'> & {guard:(action:PaymentAction)=>void;settle:(batch:Batch)=>void};
export type ShieldOps = Pick<Ops,'account'|'debit'|'fields'|'changeController'|'isGuardianKey'>;
export type AssetOps = Pick<Ops,'fields'|'debitToken'|'creditToken'>;
export type MarketOps = AssetOps & Pick<Ops,'account'|'debit'>;
export type RegistryOps = Pick<Ops,'fields'|'move'|'text'>;
export type CouncilOps = RegistryOps & Pick<Ops,'account'|'debit'>;
export type CommerceOps = MarketOps & Pick<Ops,'quoteDetails'>;
interface Roster {previous?:{sequence:number};network:string;members:{apiPort:number,publicKey:string}[]}
export interface PublicReply {
  genesis:{validatorKeys:string[],network:string}; keys:string[]; generation:number; meta?:unknown; lineage?:object;
  pin:string;validatorSuite:number;apiHost:string;apiPort:number;ready:boolean;quorum:number;
  lastSync:number;id:number;identity:string;links:number[];hash:string;tip:string;network:string;
  height:number;connected:boolean;transitions:{proposal:Roster}[];origin:Roster;
}

// A signed envelope is still untrusted. Each execution branch checks its
// specific fields, bounds and authorization before changing state.
type Ref = {id:string};
type Units = {amount:number};
type Recipient = {to:string};
type Payout = Recipient & Units;
type Asset = {symbol:string};
type Deadline = {expiresAt:number};
type Description = {title:string;summary:string};
type Bid = Asset & Deadline & {token:number;oth:number;side:string;maxCreatorFeeMilliPct:number};
type Liquidity = Asset & Deadline & {token:number;oth:number;shares:number};
type Part = {plan:string;part:number;parts:number;until:number;prevHeight:number};
type Transfer = Payout & {memo?:string;payments?:never};
type Multi = {payments:Payout[];memo?:string;to?:never;amount?:never};
type NoFields = Record<never,never>;
interface Instructions {
  transfer:Transfer; multiTransfer:Multi; atomicTransfer:Transfer & Part; atomicPayout:Multi & Part;
  stake:Units & {validator?:number}; unstake:Units & {validator?:number}; claimRewards:NoFields;
  createSafe:Units & {key:string;proof:string}; withdrawSafe:Ref & Payout & {proof:string};
  createEscrow:Payout & Deadline & {unlockAt:number}; claimEscrow:Ref; refundEscrow:Ref;
  participate:{validator:number;policy:string;epoch:number;anchor:string};
  mine:{epoch:number;solution:number}; reportDoubleVote:{validator:number;first:string;second:string};
  limit:Units; createToken:Asset & {name:string;supply:number;profile?:Table<string>;creatorFeeBps?:number;tiered?:boolean;feePolicy?:FeePolicy};
  sendToken:Asset & Payout;
  approveToken:Asset & Units & Deadline & {spender:string;expected:number};
  revokeToken:Asset & {spender:string;expected:number;amount?:never};
  transferFromToken:Asset & Payout & {owner:string;expected:number};
  burnToken:Asset & Units; lockToken:Asset & Units & {unlockAt:number}; unlockToken:Asset & Ref & {amount?:never};
  issueNft:{name:string;uri?:string}; transferNft:Ref & Recipient;
  createPool:Asset & {oth:number;token:number};
  swap:Asset & Units & Deadline & {side:string;minOut:number;maxCreatorFeeMilliPct?:number};
  propose:{title:string}; vote:Ref & {yes:boolean};
  grant:Payout & Deadline & {agent:string;periodMs?:number}; spend:Ref & Units; revoke:Ref;
  guardians:{guardians:string[];threshold:number}; recover:{owner:string;newKey:string};
  cancelRecovery:NoFields; claim:{owner:string};
  deploy:{name:string;code:string}; call:Ref & {input:number};
  rotate:{newKey:string}; cancelRotation:NoFields; acceptRotation:{owner:string};
  createMultisig:Units & {members:string[];threshold:number}; fundMultisig:Ref & Units;
  proposePayment:Payout & {vault:string}; approvePayment:Ref; cancelPayment:Ref;
  sponsor:Units & Deadline & {beneficiary:string}; revokeSponsor:Ref; relay:Ref & Transfer;
  placeOrder:Bid; fillOrder:Ref & Bid; cancelOrder:Ref; addLiquidity:Liquidity; removeLiquidity:Liquidity;
  fundService:Description & Payout & {role:string;evidence:string};
  upgradePayouts:Description; fundProposal:Description & Payout; proposeTarget:Description; executeChange:Ref;
  registerName:{name:string}; renewName:{name:string;revision:string}; cancelName:{name:string;revision:string};
  offerName:Recipient & {name:string;revision:string}; acceptName:{name:string;revision:string};
  sendName:Payout & {name:string;revision:string};
  certifyFile:{title:string;digest:string;size:number;kind:string;previous?:string}; revokeFile:Ref;
  requestPay:Payout & Deadline & {reference:string}; sealedNote:Recipient & {iv:string;ciphertext:string};
  proposeChange:Description & {category:string;digest:string}; voteChange:Ref & {yes:boolean};
  fundStream:Payout & Asset & {reference:string;startsAt:number;cliffAt:number;endsAt:number}; claimStream:Ref;
  fundMilestone:Payout & Deadline & {reference:string;stages:number};
  releaseMilestone:Ref & {stage:number}; refundMilestone:Ref;
  swapRoute:Asset & Units & Deadline & {outputSymbol:string;minBridge:number;minOut:number;sellFeeCap:number;buyFeeCap:number};
  publish:{kind:string;title:string;caption:string;mime:string;digest:string;size:number;data:string;recipient?:string};
  shieldSend:Payout & {delayMs:number}; shieldCancel:Ref; shieldRelease:Ref;
  shieldAdd:Recipient; shieldRemove:Recipient; shieldTrusted:{mode:string;id?:string}; shieldNominate:{backup:string};
  shieldEnroll:Ref & {owner:string}; shieldFreeze:Ref & {owner:string}; shieldRecover:Ref & {owner:string};
  shieldVeto:Ref; shieldRetire:Ref;
}
export type Instruction<K extends keyof Instructions=keyof Instructions> = {
  [T in K]: {type:T;network?:string} & Instructions[T]
}[K];
export type AssetRule = Instruction<'approveToken'|'revokeToken'|'transferFromToken'|'burnToken'|'lockToken'|'unlockToken'>;
export type MarketRule = Instruction<'placeOrder'|'fillOrder'|'cancelOrder'|'addLiquidity'|'removeLiquidity'>;
export type CommerceRule = Instruction<'fundStream'|'claimStream'|'fundMilestone'|'releaseMilestone'|'refundMilestone'|'swapRoute'>;
export type CouncilRule = Instruction<'fundService'|'upgradePayouts'|'fundProposal'|'proposeTarget'|'executeChange'>;
export type RegistryRule = Instruction<'registerName'|'renewName'|'offerName'|'cancelName'|'acceptName'|'sendName'|
  'certifyFile'|'revokeFile'|'requestPay'|'sealedNote'|'proposeChange'|'voteChange'> & {name?:string;revision?:string};
export type AccountRule = Instruction<'rotate'|'cancelRotation'|'acceptRotation'|'createMultisig'|'fundMultisig'|
  'proposePayment'|'approvePayment'|'cancelPayment'|'sponsor'|'revokeSponsor'|'relay'>;
