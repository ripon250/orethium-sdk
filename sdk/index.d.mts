export type Transfer04 = Readonly<{to:Address; amount:number; memo?:string}>;
export type Review04 = Readonly<{chainId:string; address:Address; publicKey:string; network:string; nonce:number; payment:Transfer04; bytes:Uint8Array}>;
/** Amounts are integer micro-OTH. These operations never submit to an RPC. */
export declare function signTransfers04(wallet: Wallet, network:string, firstNonce:number, payments:readonly Transfer04[]):Promise<Tx[]>;
export declare function approveTransfer04(signer: Pick<Wallet,'address'|'publicKey'>, network:string, nonce:number, payment:Transfer04, approve:(review:Review04)=>Promise<string>):Promise<Tx>;
export type Address = `OTH${string}`;
export type Wallet = { address: Address; publicKey: string; privateKey: string };
export type Action = { type: string; [field: string]: unknown };
/** Signed profile fields are immutable. Compressed artwork includes the data URL prefix. */
export type WebPImage = `data:image/webp;base64,${string}`;
export type TokenProfile = {
  description?: string;
  website?: string;
  x?: string;
  telegram?: string;
  discord?: string;
  logo?: WebPImage | '';
  banner?: WebPImage | '';
};
export type FeePolicy =
  | { mode: 'creator' }
  | { mode: 'holders' }
  | { mode: 'charity'; charity: Address; name?: string }
  | { mode: 'split'; shares: { address: Address; bps: number }[] };
export type CreateTokenAction = {
  type: 'createToken';
  name: string;
  symbol: string;
  supply: number;
  profile?: TokenProfile;
  feePolicy?: FeePolicy;
  network?: string;
} & ({ tiered: true; creatorFeeBps?: 0 } | { tiered?: false; creatorFeeBps?: number });
export type CreatePoolAction = {
  type: 'createPool'; network?: string; symbol: string; token: number; oth: number;
};
export type SwapAction = {
  type: 'swap'; network?: string; symbol: string; side: 'buy' | 'sell'; amount: number;
  minOut: number; expiresAt: number;
  /** Required for a tiered market only. 950 means 0.950 percent. */
  maxCreatorFeeMilliPct?: number;
};
export type Token = {
  symbol: string; name: string; owner: Address; supply: number;
  initialSupply?:number; burned?:number;
  allowances?:Partial<Record<Address,Partial<Record<Address,Allowance>>>>;
  locks?:Record<string,{owner:Address;amount:number;createdAt:number;unlockAt:number}>;
  balances: Partial<Record<Address, number>>;
  profile: TokenProfile; tiered: boolean; creatorFeeBps: number; feePolicy: FeePolicy;
  /** Cumulative fee collected in micro-OTH, including the amount still in feeVault. */
  creatorFees: number;
  feeVault: number;
  feePaid: Partial<Record<Address, number>>;
  holderSnapshot: Partial<Record<Address, number>>;
  lastFee: null | { height: number; txId: string; amount: number; feeMilliPct: number };
  lastPayout: null | { height: number; total: number; recipients: number; txId?: string };
};
export type Pool = {
  symbol: string; owner: Address; token: number; oth: number; supply: number;
  feeBps: 30; creatorFeeBps: number; tiered: boolean;
  positions?:{total:number;balances:Partial<Record<Address,number>>};
};
export type EscrowAction =
  | { type: 'createEscrow'; to: Address; amount: number; unlockAt: number; expiresAt: number; network?: string }
  | { type: 'claimEscrow' | 'refundEscrow'; id: string; network?: string };
export type Escrow = {
  id: string; from: Address; to: Address; amount: number;
  createdAt: number; unlockAt: number; expiresAt: number;
} & (
  | { status: 'locked'; settledAt: null; settlement: null }
  | { status: 'claimed' | 'refunded'; settledAt: number; settlement: string }
);
export type MineAction = { type: 'mine'; network?: string; epoch: number; solution: number };
export type MiningEra = {
  era: number; startsAt: number; endsAt: number;
  reward: number; budget: number; cumulative: number; firstSlot: number; lastSlot: number;
};
/** All monetary fields are micro-OTH. Time fields are UTC milliseconds. */
export type Emission = {
  cap: number; premine: number; mineable: number; issued: number; mined: number;
  remaining: number; unlocked: number; available: number;
  startedAt: number; endsAt: number; asOf: number;
  slot: number; slotMs: number; halvingSlots: number; era: number; eraYears: number; nextHalvingAt: number | null; nextUnlockAt: number | null;
  reward: number; nominalReward: number; canMine: boolean; closed: boolean; eras: MiningEra[];
};
export type Validator = {
  id: number; identity: string; online: boolean; height: number; links: number[];
  pid: number | null; port: number | null; leader: boolean; lastLeader: number | null;
  traffic: Record<string, number>; transport: string; group: string; cipher: string; error?: string;
};
export type Account = {
  balance:number; staked:number; nonce:number; rewards?:number; mined?:number;
  requireHybrid?:boolean; requireFast?:boolean;
  day?:number; spentToday?:number; dailyLimit?:number; pendingLimit?:{amount:number;readyAt:number}|null;
  controller?:Address|null; guardians?:Address[]; threshold?:number; settledInvoices?:Record<string,string>;
  shield?:{contacts:Partial<Record<Address,number>>; standby:object|null; restricted:boolean; incident?:{endsAt:number}|null};
};
export type PerformanceSample = {endMs:number;periodSeconds:60;transactions:number;credits:number;blocks:number;votes:number;tps:number};
export type LedgerState = Record<string, unknown> & {
  chainId:string; network:string; height:number; treasury:Address; supply:number; issued:number; timestamp:number;
  accounts:Partial<Record<Address,Account>>; validatorKeys:string[];
  economy:{mined:number;startedAt:number|null;epoch:number;reserve:number;distributed:number;claimed:number;fee:number;fees:number};
  contracts:Record<string,{id:string;owner:Address;name:string;code:string;value:number}>;
  certificates?:Record<string,Certificate>; shieldSends?:Record<string,{status:string}>;
  tokens: Partial<Record<string, Token>>; pools: Partial<Record<string, Pool>>;
  escrows?: Partial<Record<string, Escrow>>;
};
export type Certificate = {issuer:Address;height:number;createdAt:number;title:string;digest:string;size:number;kind:string;
  version:number;previous:string|null;next:string|null;revokedAt:number|null};
export type LocalCompanion = {online:boolean;at?:number;port?:number};
export type BlindJobStatus = {jobId:string;status:string;submittedAt:number;expiresAt:number|null};
export type Snapshot = {format:'OTH-SNAPSHOT-3'; genesis:LedgerState; keys:string[]; blocks:Block[]; state:LedgerState; tip:string};
export type LocalState = LedgerState & {
  version: string; vault?: 'windows-user' | 'scrypt'; emission:Emission; validatorSuite:0|3|4;
  recentPerformance:PerformanceSample; examples?:{code:string;name:string}[];
  validators: Validator[]; blocks: Receipt[]; serverTime?: number; token?: string;
  readOnly?:boolean; connected?:boolean;
};
export type Tx = {
  chainId: string;
  id: string;
  nonce: number;
  from: Address;
  action: Action;
  publicKey: string;
  signature: string;
};
export type Block = {
  height: number;
  timestamp: number;
  hash: string;
  stateRoot: string;
  prevHash: string;
  txs: Tx[];
  votes: { id: number; signature: string }[];
};
export type Receipt = Omit<Block, 'votes' | 'txs'> & {
  /** Zero-based position and total transaction count for a grouped transfer. */
  index?:number;
  blockTransactions?:number;
  votes: number[];
  txs: Omit<Tx, 'publicKey' | 'chainId' | 'signature'>[];
};
export type StreamReceipt = Receipt & {paymentStatus:'staged'|'settled';plan:string|null};
/** Reconcile each transaction ID on the original installation before deciding whether to retry. */
export type UnconfirmedSubmission = Error & {code:'OTH_SUBMISSION_UNCONFIRMED'; transactionIds:string[]};
export const UNIT: 1000000;
export function amount(value: string | number): number;
export function generateWallet(): Wallet;
export function generateFastWallet(): Wallet & {algorithm: 4};
export type Suite = 1 | 2 | 3 | 4;
export function generateEnvelopeWallet(tag?: Suite): Wallet & { algorithm: Suite };
export function keyVersion(publicKey: string): Suite | 0;
export function validAddress(value: string): value is Address;
export function signTx(wallet: Wallet, nonce: number, action: Action): Tx;
export type NetworkDescriptor={
  format:'OTH-NETWORK-1';name:string;network:string;genesis:string;chainId:string;
  assetId:string;symbol:'OTH';decimals:6;readOnly:boolean;testnet:true;publicLaunch:false;
  addressPrefix:'OTH';caseSensitive:true;validatorSuite:Suite|0;validatorCount:4|7;quorum:3|5;profile:'devnet'|'testnet';
  rpc:string;events:string;assetDirectory:string;explorer:string;tip:string;height:number;
  mining:{protocol:'OTH/MINE/1';bits:number;encoding:string};methods:string[];
};
export type AssetRecord={id:string;symbol:string;name:string;decimals:6;native:boolean;supply:number;issuer:Address|null;market:string|null};
export type Holding=AssetRecord & {balance:number;liquid:number;locked:number;vesting:number};
export type Credit={eventId:string;txId:string;index:number;blockHash:string;height:number;from:Address;operator:Address;to:Address;assetId:string;amount:number;symbol:string;kind:string;memo:string};
export type Cursor<T>=Page<T> & {network:string;nextOffset:number|null};
export type Portfolio={network:string;height:number;tip:string;address:Address;controller:Address;nonce:number;nfts:number;native:AssetRecord & {liquid:number;balance:number;staked:number;vesting:number;balanceWithVesting:number;orderEscrow:number};tokens:Omit<Cursor<Holding>,'network'|'height'|'tip'>};
export type Invoice = {id:string;network:string;recipient:Address;units:number;reference:string;memo:string;created:number;
  afterHeight:number;status:'paid'|'open'|'duplicate';payments:{id:string;height:number;from:Address;at:number}[]};
export type ContractReport = {id:string; matches:boolean; source:'submitted bytes'|'ledger'; details:object; sha3:string; before?:number; after?:number};
export type RpcReply = {jsonrpc:'2.0'; id:number|string|null; error?:{code:number;message:string}; result?:Record<string,unknown>|null};
export type ApiOperation = {summary:string;parameters:object[];responses:Record<string,object>;security?:Record<string,string[]>[];
  requestBody?:{required:true;content:{'application/json':{schema:{properties?:Record<string,object>;oneOf?:object[]}}}}};
export type ApiSpec = {info:{title:string; version:string}; paths:Record<string,{get?:ApiOperation; post?:ApiOperation}>};
export type MiningJob = {format:'OTH-WORK-1'; network:string; from:Address; nonce:number; epoch:number; networkBits?:number};
export type Simulation = {from:Address; available:number; staked:number};
export class Orethium {
  network():Promise<NetworkDescriptor>;
  assets(options?:PageOptions & {symbol?:string}):Promise<Cursor<AssetRecord>>;
  portfolio(address:Address,options?:PageOptions):Promise<Portfolio>;
  credits(height:number,options?:PageOptions & {address?:Address}):Promise<Cursor<Credit> & {blockHeight:number;blockHash:string;previous:string;votes:number;confirmations:number}>;
  quote(symbol:string,options:{side:'buy'|'sell';amount:number;slippageBps:number;ttlSeconds?:number}):Promise<{action:SwapAction;out:number;input:string;output:string;creatorFee:number;feeMilliPct:number;lpFeeBps:number;network:string;tip:string;height:number;slippageBps:number}>;
  constructor(url?: string);
  readonly url:string;
  request(path:'committee'):Promise<{keys:string[];genesis:LedgerState}>;
  request(path:'community'):Promise<{revision:number}>;
  request(path:'drill'):Promise<{running:boolean;started:number;last?:{passed:true;report:{verified:{certificateReplay:boolean}}}|{passed:false;message:string}}>;
  request(path:'simulate',data:{txs:Tx[]}):Promise<Simulation>;
  request(path:`certificates/${string}`):Promise<Page<Certificate & {id:string}>>;
  request(path:`changes/${string}`):Promise<{id:string;yes:number;network:string;tip:string;height:number}>;
  request(path:'performance'):Promise<PerformanceSample>;
  request(path:'status'):ReturnType<Orethium['status']>;
  request(path:'snapshot'):Promise<Snapshot>;
  request(path:'state'):Promise<LocalState>;
  request(path:'openapi.json'):Promise<ApiSpec>;
  request(path:'session'):Promise<{token:string}>;
  request(path:'mining/session',data:{op:'open';from:Address}):Promise<{id:string;token:string}>;
  request(path:'mining/session',data:{op:'poll';id:string;claims:number;earned:number}):Promise<{job:MiningJob|null;solution:number|null;nextUnlockAt?:number|null}>;
  request(path:'mining/session',data:{op:'close';id:string}):Promise<{closed:true}>;
  request(path:'checkpoint',data:Record<string,never>):Promise<Receipt>;
  request(path:'gateway',data:{recipient:Address;units:number;reference:string}):Promise<Invoice>;
  request(path:`gateway?${string}`):Promise<Invoice[]>;
  request(path:`names/${string}`):Promise<{name:string;owner:Address;revision:string;until:number;network:string;height:number;tip:string}>;
  request(path:`route/${string}`):Promise<{action:Action;out:number;input:string;output:string;bridge:number;network:string;height:number;tip:string}>;
  request(path:`orderbook/${string}`):Promise<Cursor<{id:string;maker:Address;symbol:string;side:'buy'|'sell';token:number;oth:number;expiresAt:number;expired:boolean}>>;
  request(path:'tokens'|`tokens?${string}`):Promise<Page<Market>>;
  request(path:`token/${string}/holders`|`token/${string}/holders?${string}`):Promise<Page<Holder>>;
  request(path:`token/${string}/activity`|`token/${string}/activity?${string}`):Promise<Page<TokenEvent>>;
  request(path:`token/${string}`):ReturnType<Orethium['token']>;
  request(path:'contracts/verify',data:Record<string,unknown>):Promise<ContractReport>;
  request(path:'rpc',data:Record<string,unknown>):Promise<RpcReply|null>;
  request(path:'rpc',data:Record<string,unknown>[]):Promise<RpcReply[]|RpcReply|null>;
  request<T = unknown>(path: string, data?: Record<string, unknown> | Record<string, unknown>[]): Promise<T>;
  rpc(method:'orethium_blindProofCapabilities'):Promise<{configured:boolean;externalDelegation:false;ledgerWrites:false}>;
  rpc(method:'orethium_submitBlindProofJob'|'orethium_getBlindProofJob'|'orethium_cancelBlindProofJob',params:Record<string,unknown>):Promise<BlindJobStatus>;
  rpc(method:'orethium_getBlindProofResult',params:{jobId:string}):Promise<{statement:object;output:{commitment:string};proof:{statementId:string}}>;
  rpc(method:'oth_recentPerformance'):Promise<PerformanceSample>;
  rpc(method:'oth_status'):ReturnType<Orethium['status']>;
  rpc(method:'oth_network'):Promise<NetworkDescriptor>;
  rpc(method:'oth_assets',params?:Record<string,unknown>):ReturnType<Orethium['assets']>;
  rpc(method:'oth_credits',params:Record<string,unknown>):ReturnType<Orethium['credits']>;
  rpc(method:'oth_tokenHolders',params:Record<string,unknown>):ReturnType<Orethium['holders']>;
  rpc(method:'oth_publications',params?:Record<string,unknown>):ReturnType<Orethium['publications']>;
  rpc(method:'oth_publication',params:Record<string,unknown>):ReturnType<Orethium['publication']>;
  rpc(method:'oth_receipt',params:Record<string,unknown>):Promise<VerifiedReceipt>;
  rpc(method:'oth_simulate',params:Record<string,unknown>):Promise<Simulation>;
  rpc(method:'oth_submit',params:Record<string,unknown>):Promise<Receipt>;
  rpc(method:'oth_block',params:Record<string,unknown>):Promise<Block|null>;
  rpc(method:'oth_transaction',params:Record<string,unknown>):Promise<{transaction:Tx;height:number;hash:string}|null>;
  rpc(method:'oth_account',params:Record<string,unknown>):Promise<Account>;
  rpc(method:'oth_verifyContract',params:Record<string,unknown>):Promise<ContractReport>;
  rpc<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>;
  events(
    onMessage: (event: {
      type: 'ready' | 'block' | 'validators' | 'sync' | 'offline';
      connected?: boolean;
      height: number;
      tip: string;
      network: string;
      transactions?: string[];
    }) => void,
  ): WebSocket;
  status(): Promise<{
    version: string;
    profile?:'devnet'|'testnet';
    genesis?:string;
    sourceIndex?:number|null;
    payoutCap?:512|2048;
    gateway?:boolean;
    dispatch?:{lastWriter:number|null;blocks:number;requests:number;failovers:number;grouped:number;queue:number};
    companions?:{pool:LocalCompanion|null;reader:LocalCompanion & {connected?:boolean;height?:number;tip?:string}};
    validatorSuite: 0 | 3 | 4;
    recentPerformance: PerformanceSample;
    vault?: 'windows-user' | 'scrypt';
    protection?: 'AES-256-GCM';
    connected?: boolean;
    readOnly?: boolean;
    network: string;
    epoch?: number;
    networkBits?: number;
    chainId: string;
    height: number;
    supply: number;
    issued: number;
    emission: Emission;
    started: number;
    treasury: Address;
    tip: string;
    decimals: number;
    quorum: number;
    validators: Validator[];
  }>;
  tokens(opts?:PageOptions & {sort?:'new'|'popular';q?:string}):Promise<Page<Market>>;
  token(symbol:string):Promise<{height:number;tip:string;token:Market}>;
  holders(symbol:string,opts?:PageOptions):Promise<Page<Holder>>;
  activity(symbol:string,opts?:PageOptions):Promise<Page<TokenEvent>>;
  publications(opts?:PageOptions & {kind?:Kind;address?:Address;q?:string}):Promise<Page<Post>>;
  publication(id:string):Promise<{publication:VerifiedReceipt & {tx:{action:Publication}}}>;
  receipt(id:string):Promise<VerifiedReceipt>;
  signIn(wallet:Wallet,pinnedNetwork:string):Promise<Identity & {session:string}>;
  session(session:string):Promise<Identity>;
  signOut(session:string):Promise<{signedOut:true}>;
  state(): Promise<LocalState>;
  account(
    address: Address,
  ): Promise<Account & {address:Address}>;
  block(height: number): Promise<Block>;
  faucet(to: Address): Promise<Receipt>;
  submit(txs: Tx[]): Promise<Receipt>;
  prepare(wallet: Wallet, ...actions: Action[]): Promise<Tx[]>;
  streamTransfers(wallet: Wallet, actions: {type:'transfer';to:Address;amount:number;memo?:string;network?:string}[],
    options?:{batchSize?:number;pin?:string;planPin?:string;lineage?:unknown;signal?:AbortSignal;onBlock?:(receipt:StreamReceipt)=>void|Promise<void>}):Promise<StreamReceipt[]>;
  payMany(wallet:Wallet,payments:{to:Address;amount:number}[],memo?:string):Promise<Receipt>;
  /** Only the final certified part settles the entire payout. Prefixes spend nonces, never funds. */
  streamPayouts(wallet:Wallet,payments:{to:Address;amount:number}[],
    options:{pin:string;planPin?:string;lineage?:unknown;memo?:string;signal?:AbortSignal;onBlock?:(receipt:StreamReceipt)=>void|Promise<void>}):Promise<StreamReceipt[]>;
  send(wallet: Wallet, ...actions: Action[]): Promise<Receipt>;
}

export type Allowance={revision:number;remaining:number;limit:number;startsAt:number;expiresAt:number;revoked:boolean};
export type AssetAction={symbol:string;network?:string} & (
  | {type:'approveToken';spender:Address;expected:number;amount:number;expiresAt:number}
  | {type:'revokeToken';spender:Address;expected:number}
  | {type:'transferFromToken';owner:Address;to:Address;amount:number;expected:number}
  | {type:'burnToken';amount:number}
  | {type:'lockToken';amount:number;unlockAt:number}
  | {type:'unlockToken';id:string});
export type Kind='text'|'image'|'video';
export type Publication={type:'publish';kind:Kind;title:string;caption:string;recipient?:Address;mime:string;digest:string;size:number;data:string;network?:string};
export type Context={network:string;origin:string};
export type Identity=Context & {address:Address;scope:'identity:read';expiresAt:number};
export type Challenge=Context & {format:'OTH-LOGIN-1';address:Address;publicKey:string;createdAt:number;message:string;nonce:string;file:null};
export type Proof=Omit<Challenge,'format'|'file'> & {format:'OTH-PROOF-1';file:null|{digest:string;size:number};signature:string};
export function createProof(wallet:Wallet,input:{message:string;file?:Blob|null},context:Context):Promise<Proof>;
export function verifyProof(proof:Proof,file:Blob|null,context:Context):Promise<{verified:true;address:Address}>;
export function signLogin(wallet:Wallet,challenge:Challenge,context:Context):Promise<Challenge & {signature:string}>;
export function buildPublication(input:{kind:Kind;title:string;caption?:string;recipient?:Address;file?:Blob|null}):Promise<Publication>;
export function matchPublication(action:Publication):Promise<true>;
export type VerifiedReceipt={tx:Tx;signer:Address;verified:true;votes:number;blockHash:string;timestamp:number;height:number;
  paymentStatus?:'staged'|'settled';settlementHeight?:number;settlementHash?:string};
export type Post=Omit<VerifiedReceipt,'verified'|'signer'|'tx'> & {tx:Pick<Tx,'id'|'from'|'nonce'> & {action:Omit<Publication,'data'>}};
export type PageOptions={limit?:number;offset?:number};
export type Page<T>={height:number;tip:string;total:number;limit:number;offset:number;items:T[]};
export type Market=Pick<Token,'symbol'|'name'|'owner'|'supply'|'creatorFees'> & {initialSupply:number;burned:number;locked:number;
  holders:number;transfers:number;swaps:number;traders:number;volumeOth:string|number;liquidityOth:number;tokenReserve:number;
  priceOth:number|null;createdAt:number;createdHeight:number;createdTx:string;lastActivity:number;popularityRank:number|null};
export type Holder={address:Address;liquid:number;locked:number;balance:number;sharePct:number};
export type TokenEvent={id:string;height:number;timestamp:number;type:string;from:Address;signer:Address;to:Address|null;
  amount:number|null;side:'buy'|'sell'|null;oth:number|null;creatorFee:number|null;priceOth:number|null};
