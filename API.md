# Orethium local API changes in 0.11

## Build 23 native application services

Use [the native portal](docs/PORTAL-23.md) for browser wallet and mining sessions and [the pool protocol](docs/POOL-23.md) for reviewed mining distributions. The native gateway JSON-RPC method `oth_submitActions` accepts two parameters, a verified head hash and 1 to 48 signed transactions. The action allowlist covers transfer, multiTransfer, stake, unstake, claimRewards, sendToken and mine. The aggregate JSON must fit the three MiB gateway bound. The reply returns the certified head, previous tip and transaction IDs in submission order. Reconcile the IDs on an uncertain result. Never send a seed or password to RPC.


Read [the 0.11 integration guide](FEATURES-11.md#data-access) and [OpenAPI](http://127.0.0.1:19748/api/openapi.json) for the full node, merchant gateway and local mining relay.

| GET | Response |
| --- | --- |
| /api/downloads | Available versioned files, sizes, SHA-256 and local signing key fingerprint |
| /api/downloads/{id} | Named attachment if the pinned signature and file digest verify |
| /api/orderbook/{symbol} | Market reserves, position units, open orders, expiry flags and pagination. JSON-RPC method oth_orderbook accepts symbol, limit and offset |

Use signed placeOrder, fillOrder, cancelOrder, addLiquidity and removeLiquidity actions with explicit bounds. The exact input types and examples appear in [ledger tests](ledger/markets11.test.mjs). Check networkBits on /api/status before searching or validating a mining proof. The pool receipt carries networkBits when the target exceeds 18. See [operator changes](network/HANDOFF.md) for lineage verification.

## Local testnet bridge

Open the [testnet guide](http://127.0.0.1:19748/developers/continuity) for a walkthrough. The normal site serves the following routes for the optional disposable pilot. Plain `/api/status` always describes devnet on the main site. Choosing Testnet in a page changes which data that page requests. The explicit prefix on a request selects its ledger.

| Request | Result |
| --- | --- |
| `GET /api/testnet/status` | Check `profile`, `genesis`, `network`, `tip`, `height`, `quorum`, `connected` and `payoutCap` before submitting. |
| `GET /api/testnet/providers` | Compare endpoint index, validator ID, readiness and height. A missing endpoint may return a null ID. |
| `GET /api/testnet/summary` | The homepage reads `available`, a short status and the provider list. An unavailable pilot returns HTTP 200 with only `available: false` so the rest of the site can load. |
| `GET /api/testnet/committee` and `GET /api/testnet/block/{height}` | Public committee and certified block. Height zero selects genesis. |
| `GET /api/testnet/account/{address}` | Case-sensitive public address, balance and nonce. Amounts use integer micro-OTH. |
| `GET /api/testnet/transaction/{id}` | Look up an existing signed payment using its 64-character hex ID. |
| `GET /api/testnet/credits/{height}` | For a positive height, optionally filter by `address`. Start at `offset=0` with a `limit` of 1 to 100. Follow `nextOffset` until null. |
| `POST /api/testnet/demo-coins` | Supply only `to` with a test wallet address. Each successful request sends 100 test OTH from the pilot allocation. |
| `POST /api/testnet/submit` | Supply only `txs` with 1–64 signed suite 04 `transfer` or `multiTransfer` transactions bound to this pilot. |

Use `Content-Type: application/json` and the `X-OTH-Local` token from the main site's `GET /api/session` for writes. Limit the JSON body to 1 MiB. Keep the original IDs for reconciliation. If delivery is uncertain, inspect the transaction record and nonce before authorizing another payment.

The site connects to a fixed loopback gateway. The pilot's `OTH_GATEWAY_PORT` and the site's `OTH_TESTNET_PORT` default to 19760. Set `OTH_TESTNET_PORT=0` to disable this bridge. An optional `OTH_TESTNET_GENESIS` on the main node must be the independently verified lowercase genesis hash. The first accepted seven-seat committee is pinned until the main server exits. A missing pilot or mismatched pin returns HTTP 503 on all pilot operations except the homepage summary. For a replacement pilot, follow [the restart procedure](NETWORK-20.md#start-locally). The bridge excludes arbitrary upstreams, persistent gateways and validator controls.

# Orethium 0.10.0 · Local API

## New in 0.10

Query the full node or separate read-only replica. Check connected status before using replica data. Pin the genesis hash independently. The new paths are included in the [OpenAPI specification](http://127.0.0.1:19748/api/openapi.json). [Client setup](sdk/CLIENTS.md) covers PHP and Python.

| GET path | JSON-RPC method | Meaning |
| --- | --- | --- |
| /api/names/{name} | oth_resolve | Active .oth owner, expiry and revision at the current tip |
| /api/certificates/{digest} | oth_certificate | Lowercase SHA-256 lookup with limit and offset |
| /api/changes/{id} | oth_proposal | Uppercase proposal transaction ID, snapshot and ballots |
| /api/route/{symbol} | oth_route | Two pools via OTH. Supply outputSymbol, amount and slippageBps. Optional ttlSeconds defaults to 60. |
| /api/compact/{height} | HTTP only | Binary OCB1 record. Use the [light verifier](network/COMPACT.md) before relying on a block. |

The OTH-PAY-1 import consists of format, network, to, amount, reference and expiresAt. It authorizes nothing until a local user reviews and signs the corresponding requestPay action. Values use integer micro-OTH and Unix milliseconds. References are 4–48 ASCII letters, digits, underscores or hyphens. The exact recipient, reference and amount can settle once across all payers. Each payer can use an ordinary recipient and reference pair once, even if the amount changes. For [reserved invoice references](ledger/README.md#invoice-matching), paying the wrong amount leaves the correct amount payable. This development ledger allows up to 4,096 portable payments per payer. For requestPay events the explicit delivery memo is the reference. Verify recipient, amount and reference before crediting an invoice.

[Shield](ledger/SHIELD.md) and [Commerce](ledger/COMMERCE.md) document their additional actions. [Registry](ledger/registry.mjs) implements names, certificates, encrypted notes, proposal snapshots and payments. Use the regular account nonce, network binding and hybrid submission pipeline for all actions. Keep cleartext, standalone keys and private files off the ledger.

Use this guide for the supervised local node. Start it from the project root with `node server.mjs` and open [Developer hub](http://127.0.0.1:19748/developers). The default origin is `http://127.0.0.1:19748`. When a preview is already running, connect to that installation directly.

[OpenAPI 3.1 JSON](http://127.0.0.1:19748/api/openapi.json) · [JavaScript SDK](sdk/index.mjs) · [TypeScript declarations](sdk/index.d.mts) · [Token explorer](http://127.0.0.1:19748/explorer/tokens) · [Sign in](http://127.0.0.1:19748/security/sign-in) · [Media studio](http://127.0.0.1:19748/media)

The endpoints use plain HTTP on IPv4 loopback. Run the node on a trusted computer. Local processes can obtain the request token, read the ledger and use local operator endpoints. Keep the server bound to loopback. Every OTH amount, market, invoice and grant here is for local testing.

## Service status

The [group launcher](README.md#start-the-local-preview) adds optional companions metadata to GET /api/status. Check companions.reader.online, connected, height and tip. An online reader can lag the node. A null companions.pool means the viewer is disabled. A viewer heartbeat confirms only that the dashboard process is alive. Its separate loopback origin exposes GET /api/rounds for [aggregate pool data](pool/README.md). This endpoint cannot approve a claim or payment.

## First read

Save each JavaScript example as a separate `.mjs` file in the project root and run it with Node.js 24.21.x. The first example reads a running node and prints a compact directory. A fresh installation returns empty lists.

```js
import { Orethium } from './sdk/index.mjs';

const node = new Orethium(process.env.OTH_URL);
const status = await node.status();
console.log({
  version: status.version, network: status.network, height: status.height,
  tip: status.tip, suite: status.validatorSuite, quorum: status.quorum,
});
const { items } = await node.tokens({ sort: 'new', limit: 5 });
console.table(items.map(({ symbol, holders, supply, locked }) =>
  ({ symbol, holders, supply, locked })));
if (items.length) {
  const { symbol, createdTx } = items[0];
  console.table((await node.holders(symbol, { limit: 5 })).items);
  console.log('Issue verified by node', (await node.receipt(createdTx)).verified);
}
console.log('Published posts', (await node.rpc('oth_publications', { limit: 1 })).total);
```

The SDK accepts `http://127.0.0.1` with a port. `OTH_URL` is an optional setting used by these examples. To choose a different server port at launch, set `OTH_PORT`. Developer scripts that start their own node should explicitly set `hybridValidators: 4` and a fresh data directory. The library also supports compatibility fixtures.

### Values to preserve

- **Installation.** Record `network` and the height-zero block hash from a trusted copy of the intended installation. A reset can produce a different committee and network at the same URL. Compare both before signing or trusting historical data. `network` and the genesis hash are distinct identifiers.
- **Wallet.** Preserve all 61 address characters. The prefix is uppercase `OTH` and the remaining 58 characters are case-sensitive. The SDK's `validAddress` checks the checksum. A token-holding address can exist without a funded native account.
- **Units.** One OTH or one issued token is 1,000,000 integer units. `amount('0.125')` returns `125000`. Send a positive safe integer for amounts. Use decimal strings as inputs to `amount`. Times are Unix milliseconds. Validators use the block timestamp for expiry.
- **Signing.** The CLI network uses four suite 04 validators with a three-validator quorum. A suite 04 signature requires ML-DSA-65 and SLH-DSA-SHA2-192f. A compatible suite 03 wallet uses the 128s variant. Account policy can require suite 04. [Signature format](ledger/ENVELOPES.md)

## HTTP requests

All paths below are relative to the node origin. See the [current schema](services/openapi.mjs). The implementation also serves operator utilities, a miner download and a WebSocket stream.

Send `Content-Type: application/json` with every POST on the full node. All POSTs except the paired worker require `X-OTH-Local` from `GET /api/session`. The SDK adds this header automatically, so use a separate request for the worker. Keep the node token in memory. It changes when the node restarts. The server checks the exact host and, if provided, the request origin. A mismatched origin or request token returns HTTP 403.

Example using PowerShell on the same machine as the node. This calls two read methods.

```powershell
$origin = 'http://127.0.0.1:19748'
$local = Invoke-RestMethod -Uri "$origin/api/session"
$headers = @{ 'X-OTH-Local' = $local.token }
$body = @(
    @{ jsonrpc = '2.0'; id = 1; method = 'oth_status'; params = @{} }
    @{ jsonrpc = '2.0'; id = 2; method = 'oth_tokens'; params = @{ limit = 3 } }
) | ConvertTo-Json -Depth 5
Invoke-RestMethod -Method Post -Uri "$origin/api/rpc" -Headers $headers -ContentType 'application/json' -Body $body
```

### Pair an attended miner

Use only the full node at its exact `http://127.0.0.1:PORT` origin. Keep both pairing values in memory. Pass only the worker token to the miner, never the wallet ID, node session header, recovery phrase or private keys. Use a trusted local tunnel with the same port for a separate device. Avoid exposing the full node on the LAN. Both endpoints accept JSON objects up to 4,096 bytes without URL parameters.

| Wallet POST to `/api/mining/session` with the normal node header | Response |
| --- | --- |
| `{op:"open",from}` with the wallet's public address | `{id,token}` with independent random 64-character lowercase hexadecimal values |
| `{op:"poll",id,claims,earned}` about once per second, starting both counters at zero | `{job,solution}` with a nullable candidate. A candidate repeats until the challenge changes. |
| `{op:"close",id}` on Stop or wallet lock | `{closed:true}` invalidates both values |

Sessions expire on node restart or after 60 seconds without a wallet poll. Worker requests never extend that time. The node allows 32 pairings. On HTTP 429, close an unused pairing or wait for expiry.

Send a credential-free `POST /api/mining/worker` with `credentials: "omit"` and `redirect: "error"`. Omit cookies, authorization and the node header. The endpoint accepts native requests without Origin, local file requests with Origin `null`, and Android requests from `https://appassets.androidplatform.net`. The token is required even for these origins. Send it only in the body.

| Worker body | Response |
| --- | --- |
| `{token}` | `{job,claims,earned}` with wallet-reported claim count and micro-OTH earned during the session |
| `{token,nonce,epoch,solution}` | The same fields with `job:null` while a valid proof awaits the wallet. An identical retry is safe while pending. |

An active job contains `{format:"OTH-WORK-1",network,from,nonce,epoch}` and includes `networkBits` above the default of 18. A null job means wait and poll again. When the mining budget is unavailable, the response also includes `nextUnlockAt` in Unix milliseconds or null at the end of issuance. On HTTP 409, discard outdated work and poll again. HTTP 400 indicates an invalid request or proof. HTTP 403 means the pairing or client credentials were rejected.

The relay checks the proof against the current chain. The wallet must independently verify the beneficiary, network, nonce, epoch, target and proof before signing a mining claim. Only a finalized claim establishes an award. The relay never signs or submits transactions. The worker counters are for display only.

### Wallet, market and exchange reads

See the [integration guide](INTEGRATION.md) for typed examples, units, replay policy, startup and settlement. The optional replica on port 19749 serves [read-only OpenAPI](http://127.0.0.1:19749/api/openapi.json). On the replica only, POST /api/rpc takes application/json without a local session header and denies writes. It has no operator session endpoint.

| GET | RPC | Named fields |
| --- | --- | --- |
| /api/network | oth_network | None |
| /api/assets | oth_assets | Optional symbol, offset, limit |
| /api/portfolio/{address} | oth_portfolio | address and optional offset, limit |
| /api/credits/{height} | oth_credits | height and optional address, offset, limit |
| /api/quote/{symbol} | oth_quote | symbol, side, amount, slippageBps and optional ttlSeconds |

The three paginated methods above default to 50 rows and return nextOffset. Use portfolio.tokens.nextOffset for token holdings. The following catalog endpoints retain their own paging defaults.

### Ledger reads

| GET path | SDK or RPC | Result |
| --- | --- | --- |
| `/api/status` | `status()` or `oth_status` | Version, network, height, tip, emission, vault method and validator status |
| `/api/performance` | `oth_recentPerformance` | Trailing 60-second counts for transactions, recipient credits, blocks and votes |
| `/api/account/{address}` | `account(address)` or `oth_account` | Available balance, bonded units and nonce. Unused valid addresses return zero values |
| `/api/block/{height}` | `block(height)` or `oth_block` | Full transactions, votes, timestamp, state root and parent hash. REST also accepts a block hash |
| `/api/transaction/{id}` | `receipt(id)` or `oth_receipt` | Checked receipt with `tx`, `signer`, `height`, `timestamp`, `blockHash`, vote count and `verified` |
| `/api/committee` | `request('committee')` | Ordered validator public keys and canonical genesis state |
| `/api/state` | `state()` | Current state and compact history. **Includes the local request token.** Avoid dumping this response into logs |
| `/api/snapshot` | `request('snapshot')` | Complete signed history, committee, starting state and resulting state for offline replay |

A compact block replaces its vote records with validator IDs. Its transactions omit signatures and public keys. Publication data and duplicated token artwork are omitted from compact history. A checked receipt verifies the block body, certificate and transaction signature on the serving node. For independent replay, call `verifySnapshot(snapshot, pinnedGenesisHash)` from [services/snapshot.mjs](services/snapshot.mjs) using a separately retained genesis hash. The verifier recomputes the resulting state and checks supply. An untrusted snapshot cannot supply its own trust anchor.

### Token and publication queries

| GET path | SDK | JSON-RPC | Optional filters |
| --- | --- | --- | --- |
| `/api/tokens` | `tokens(options)` | `oth_tokens` | `sort=new` or `sort=popular`, `q`, paging |
| `/api/token/{symbol}` | `token(symbol)` | `oth_token` | None |
| `/api/token/{symbol}/holders` | `holders(symbol, options)` | `oth_tokenHolders` | Paging |
| `/api/token/{symbol}/activity` | `activity(symbol, options)` | `oth_tokenActivity` | Paging |
| `/api/publications` | `publications(options)` | `oth_publications` | `kind`, `address`, `q`, paging |
| `/api/publication/{id}` | `publication(id)` | `oth_publication` | None |

List responses use `{height, tip, total, limit, offset, items}`. `limit` defaults to 25 and accepts 1–100. `offset` defaults to 0. Each page reflects the latest tip at request time. Restart a multi-page read if the tip changes. `q` matches a substring of the token name or symbol, or of the post title or caption. It accepts up to 80 UTF-16 code units. For posts, `address` matches the sender or tagged recipient. Avoid repeated query keys. RPC takes the same named parameters, including `symbol` or `id` where shown in the REST path.

**Created tokens** lists all issued symbols, newest first. **Popular** includes tokens with at least one transfer, swap or filled order. Ordering uses distinct trading wallets, gross OTH volume, transfer count and creation order. A fill counts once for volume and includes both maker and taker as traders. Its activity row identifies the token sender, token recipient and signing taker. A cancellation identifies the maker receiving the returned escrow. Test wallets can influence these rankings. [Ranking and activity calculations](web/markets.js)

- `priceOth` is the current pool ratio in OTH per token. It is null before a pool opens. `volumeOth` counts gross swap volume in micro-OTH and can be a decimal integer string beyond safe integer range. `liquidityOth` is the pool's OTH reserve in micro-OTH.
- Holder rows combine `liquid` and `locked` units as `balance`. The pool reserve is separate. `sharePct` uses outstanding supply as its denominator. Only liquid holdings enter the holder fee snapshots.
- Token events identify the signed action. For delegated transfers `from` identifies the owner and the event's `signer` identifies the spending account. Use a receipt for the authenticated signing key, which can differ after controller rotation.

## Sign in or prove a statement

The [identity service](services/identity.mjs) authenticates possession of a signing key for a short-lived, read-only identity. The handle grants no transfer, recovery or administrator authority. Wallet signatures over ledger transactions remain a separate requirement. [Sign-in guide](http://127.0.0.1:19748/developers/identity)

| POST path | JSON fields | Effect |
| --- | --- | --- |
| `/api/auth/challenge` | `address, publicKey` | Issues a one-time `OTH-LOGIN-1` challenge bound to origin, network, wallet, fixed message and nonce |
| `/api/auth/verify` | `proof` | Checks the signed challenge and returns an opaque `session` handle, `scope`, address, network, origin and expiry |
| `/api/auth/session` | `session` | Returns the current `identity:read` metadata |
| `/api/auth/logout` | `session` | Revokes that handle and returns `{signedOut:true}` |

Challenges expire after two minutes. A matching verification attempt consumes the challenge even if signature verification fails. Sessions expire after ten minutes. Restart, logout or bounded cache eviction can invalidate them sooner. Both caches are in memory. Keep the wallet session separate from `X-OTH-Local`. Do not put either in a URL or distribute them with screenshots, logs or exports.

Set `OTH_NETWORK` in your shell to the installation ID you previously checked. This example generates a disposable signing identity, verifies a statement about an in-memory file, then signs out. It creates no ledger entries.

```js
import assert from 'node:assert/strict';
import { Orethium, generateFastWallet, createProof, verifyProof } from './sdk/index.mjs';

const node = new Orethium(process.env.OTH_URL);
const network = process.env.OTH_NETWORK;
assert.match(network ?? '', /^[a-f0-9]{64}$/);
assert.equal((await node.status()).network, network);
const wallet = generateFastWallet();
const { session } = await node.signIn(wallet, network);
try {
  const info = await node.session(session);
  assert.equal(info.scope, 'identity:read');
  assert.equal(info.address, wallet.address);
  const file = new Blob(['Example document']);
  const context = { origin: node.url, network };
  const packet = await createProof(wallet, { message: 'I reviewed this copy', file }, context);
  const result = await verifyProof(packet, file, context);
  assert.equal(result.address, wallet.address);
  console.log('Statement verified', result.verified);
} finally {
  await node.signOut(session);
}
```

A portable `OTH-PROOF-1` statement carries the signer, public key, message, origin, network, nonce, claimed time, signature and optional file size and SHA-256 digest. Supply the original file as a `Blob` of 1 byte through 16 MiB, or `null` for a statement alone. File bytes stay out of the proof. Anyone who has the packet can test guesses about its contents. Supply the expected origin and network independently, and compare the verified address with a known signer. This proves neither the signer's civil identity nor a trusted timestamp. [File proof guide](http://127.0.0.1:19748/developers/file-proofs) · [SDK implementation](sdk/proofs.mjs)

## Write to a disposable ledger

The following **runnable example creates and removes its own test installation**. It launches four validator processes on automatically selected loopback ports, issues a token, delegates a small transfer and publishes one public message. It does not use the preview ledger. The two disposable wallet keys exist only in this process.

```js
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempDisposableSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start } from './server.mjs';
import { Orethium, amount, buildPublication, generateFastWallet, matchPublication } from './sdk/index.mjs';
import { verifySnapshot } from './services/snapshot.mjs';

const test = mkdtempDisposableSync(join(tmpdir(), 'oth-api-'));
let app;
try {
  app = await start({
    dir: test.path, port: 0, hybridValidators: 4,
    password: randomBytes(32).toString('hex'),
  });
  const node = new Orethium(app.url);
  const genesis = (await node.block(0)).hash;
  const owner = generateFastWallet();
  const spender = generateFastWallet();
  const symbol = 'LUME';
  await node.send(owner,
    { type: 'createToken', name: 'Lume', symbol, supply: amount('1000') },
    { type: 'approveToken', symbol, spender: spender.address, amount: amount('25'),
      expected: 0, expiresAt: Date.now() + 3_600_000 },
  );
  await node.send(spender, {
    type: 'transferFromToken', symbol, owner: owner.address,
    to: spender.address, amount: amount('3.5'), expected: 1,
  });
  await node.send(owner, { type: 'revokeToken', symbol, spender: spender.address, expected: 2 });
  assert.equal((await node.holders(symbol)).total, 2);
  const post = await buildPublication({
    kind: 'text', title: 'Local exercise', caption: 'A disposable signed example.',
  });
  const block = await node.send(owner, post);
  const { publication } = await node.publication(block.txs[0].id);
  assert.equal(publication.signer, owner.address);
  assert.equal(await matchPublication(publication.tx.action), true);
  const replay = verifySnapshot(await node.request('snapshot'), genesis);
  assert.equal(replay.transactions, 5);
  console.log('Replayed', replay.transactions, 'transactions in', replay.height, 'blocks');
} finally {
  try { await app?.close(); } finally { test.remove(); }
}
```

### Prepare and submit a transaction

1. `node.prepare(wallet, ...actions)` obtains the installation and account nonce, checks any explicit `network`, then signs the actions locally with consecutive nonces. Keep private keys outside all request bodies.
2. `node.request('simulate', {txs})` validates a signed candidate against a copy of current state. The response has `from`, `available` and `staked` for the first sender's native account. Simulation neither reserves funds nor predicts every token balance.
3. `node.submit(txs)` sends the signed group for finalization. Success returns a compact block. `node.send(wallet, ...actions)` performs preparation, simulation and submission together. A rejected action prevents the entire proposed block from committing. After a timeout, look up the original transaction IDs and nonce before retrying.
4. `node.payMany(wallet, payments, memo)` sends one signed action for up to 2,048 distinct recipients. The updated `node.streamTransfers` and `node.streamPayouts` bind all signed parts to one ordered plan. Earlier blocks consume nonces. Funds move only when the final part passes all checks. See [atomic payments](ledger/README.md#atomic-streams).

### Settlement receipts

The web wallet checks the full block after submitting signed transfers, including the offline handoff path. It checks the block hash against the acknowledgement and verifies a quorum of distinct votes against the saved genesis. On a hybrid network each counted vote needs both signatures. The wallet matches the transaction IDs, senders, nonces and signatures in order before showing finality. A faucet claim has a separate check for the treasury, recipient and amount. A direct checkpoint must contain no transactions.

Cancel during review or simulation to stop the web wallet from broadcasting. After the write begins, wait for verification. If the response or certificate cannot be verified, look up the original signed IDs in the explorer before sending anything else. A light certificate check covers a specific block. Use a pinned reader or full replay to verify the complete history and ledger execution.

For both SDK stream methods, supply the trusted suite 04 genesis as `pin`. It is mandatory for bulk payouts. Omitting it for individual transfers trusts the local node for the initial genesis. The SDK checks the certified archive after each submission. Each `onBlock` receipt carries `paymentStatus` and `plan`. One-instruction plans use the original transaction type and a null plan ID. A committed callback failure includes the checked receipt on `error.receipt`.

`GET /api/transaction/{id}` and `oth_receipt` preserve the original signed instruction and its inclusion height. A staged instruction has no credit. Once settled, the receipt includes `paymentStatus: "settled"`, `settlementHeight` and `settlementHash`. For deposits use the settlement height in `oth_credits`. Each event retains its original transaction ID and leg index. Exchanges resuming inside a plan must check the earlier certified blocks before accepting any deliveries. The bundled exchange adapter does this automatically.

An interrupted prefix can be superseded by a new signed instruction from the account. An in-flight final submission may already have settled when a client loses its connection. A fresh signed plan can authorize another payment. Separate calls to `send` remain separate authorizations.

The JavaScript SDK checks reserved invoice references against existing recipient claims before a multi-block stream starts. Another payer can settle an invoice after this check. The ledger checks the invoices again at final settlement.

If the SDK cannot confirm a signed submission or its streamed archive, an error with code `OTH_SUBMISSION_UNCONFIRMED` carries `transactionIds` for the affected submission group. Reconcile those IDs with `node.receipt(id)` on the original network and check the current account nonce before retrying. A temporarily missing receipt does not establish failure. The SDK never automatically resubmits the payment.

`POST /api/simulate` and `POST /api/submit` take `{txs:[...]}` with 1–256 signed transactions. Those requests and `POST /api/rpc` must each be **at most 3 MiB**, including JSON and encoded signatures. Other JSON bodies must be at most 1 MiB. The byte cap often limits a batch before the transaction count does. A suite 04 signature is 38,974 bytes before Base64 encoding.

### Token rules and publications

Use `createToken` for initial issuance with a unique uppercase symbol of 2–12 letters and digits starting with a letter. `OTH` is reserved. A later burn decreases outstanding supply. There is no follow-up mint. See [token profile and creator fee fields](ledger/token-design.md) and [allowances, revocation, locks and burns](ledger/ASSET-RULES.md). An allowance has an owner, spender, remaining limit, expiry and revision. A spend advances the revision just as an approval or revocation does. Read the latest record before signing a change.

A signed `publish` action puts the content on the local ledger. Every reader can retrieve it. A recipient tag is public. There is no edit or delete action. Publish only material you intend to disclose, after removing sensitive metadata.

| Kind | Input to `buildPublication` | Content limit |
| --- | --- | --- |
| `text` | Required nonblank `caption`, no file | 1,600 UTF-16 code units and 6,400 UTF-8 bytes |
| `image` | `file` containing PNG, JPEG or WebP with matching MIME type | 384 KiB |
| `video` | `file` containing WebM or MP4 with matching MIME type | 1,536 KiB |

Set a title of 1–80 UTF-16 code units. Image and video captions are optional and accept up to 1,600 code units. The per-sender limits are 64 posts and 8 MiB of content per fixed 256-block window, starting at block 1. The feed omits encoded file bytes. Retrieve the full publication by ID, check the receipt and verify the digest before displaying the original. Container checks cannot establish safe decoding or ownership. [Publication guide](http://127.0.0.1:19748/developers/publications) · [Wire format](web/publication.js)

## JSON-RPC and events

Send `POST /api/rpc` with `{"jsonrpc":"2.0","id":1,"method":"oth_status","params":{}}`. Use named parameters. `node.rpc(method, params)` returns the result or throws on an RPC error. For raw batches, send 1–16 calls and correlate replies by ID. Use a separate request for each full `oth_block`, `oth_transaction`, `oth_publication` or `oth_receipt` record. A batch runs sequentially and is not atomic. Notifications omit the ID and suppress replies. HTTP 204 indicates an empty response.

In addition to the methods in the tables, the [RPC handler](services/rpc.mjs) supports these calls.

| Method | Parameters and behavior |
| --- | --- |
| `oth_transaction` | `{id}` returns the original transaction, height and block hash, or null. Use `oth_receipt` for the node's verification result |
| `oth_economy` | `{}` returns issuance and validator reward state |
| `oth_simulate`, `oth_submit` | `{txs}` follows the signed REST flow |
| `oth_verifyContract` | `{id, code?, input?}` checks stored or supplied Base64 module bytes. A matching module with an input runs on a copy. [Bounded runtime](runtime/README.md) |
| `orethium_blindProofCapabilities` | `{}` reports whether the optional job provider is configured. The bundled node has no confidential execution provider. See [job interfaces and remaining methods](runtime/CONFIDENTIAL.md) |

A valid RPC envelope can return HTTP 200 with an `error` object. Inspect `error.code` and `error.message`. The server uses −32700 for malformed JSON, −32600 for an invalid request, −32601 for an unknown method and −32602 for invalid parameters or rejected actions. Ordinary REST failures use `{error}` with HTTP 400, 403, 404 or 405. An unknown catalog record can return 400. `GET /api/block/{height}` returns 404 for a missing block while `oth_block` can return null.

Subscribe with `node.events(handler)` or `ws://127.0.0.1:19748/api/events`. The first message is `ready` plus status. A `block` event includes transaction IDs and voting validator IDs. A `validators` event follows operator changes. Sending application messages closes the stream. On disconnect, reopen and reconcile any missing heights from full blocks. [Event implementation](services/stream.mjs)

The JavaScript SDK returns a WebSocket from `node.events(handler)`. A reader also sends `sync` and `offline` notifications. The SDK closes the stream with code 4002 on invalid JSON, a changed network ID, malformed notification fields or an invalid sequence. Check the installation pin before reconnecting. Use notifications to trigger a refresh. Confirm payments from verified receipts and reconcile missed heights before advancing a deposit cursor. The SDK fixes the loopback origin at construction.

## Other local tools

| Method and path | Purpose |
| --- | --- |
| `POST /api/faucet` | `{to}` transfers 1,000 local OTH from the development treasury |
| `POST /api/contracts/verify` | Same module check as `oth_verifyContract` |
| `GET /api/gateway` | Look up local invoices by `recipient`, `id` or both. Both filters must match when provided together. Supply each filter at most once. |
| `POST /api/gateway` | `{recipient, units, reference}` opens a local invoice. Match the returned memo, exact amount and recipient on a later block. Use the invoice memo as the `reference` for a portable `requestPay` payment. The ledger rejects a second matching settlement, including a different payer. The historical duplicate status remains readable. [Gateway implementation](services/gateway.mjs) |
| `GET /api/community`, `POST /api/community` | Read or update the [local review desk](release-tools/COMMUNITY.md) |
| `GET /api/benchmark`, `GET /api/drill` | Read the latest isolated exercises. The web console can launch either using the corresponding POST route |
| `GET /api/miner-download` | Download the standalone HTML mining client |
| `POST /api/checkpoint`, `POST /api/validator` | Operator tools that advance the ledger or stop and start local peers. Use only on a disposable installation during tests |

For reproducible local checks, run `node --test test/upgrade07.test.mjs ledger/asset-rules.test.mjs`. See the [identity](evidence/identity.json), [token controls](evidence/assets.json), [explorer](evidence/explorer.json) and [media](evidence/media-ui.json) browser results. These checks use disposable installations on one host. They provide no independent audit or public deployment approval.
# Build 15 integration notes

The local gateway can combine up to 16 separate single transfers from disjoint accounts. A grouped receipt contains the caller's transaction, zero-based `index` and `blockTransactions` count. The SDK verifies the full signed archive before matching the submitted ID at the reported index. Atomic lists keep their original order and exact size. If a submission is uncertain, reconcile every original ID through the pinned reader before authorizing a new payment.

The gateway and Devnet both return `from`, `available` and `staked` for a simulation. Amounts are integer micro-OTH. A pruned mirror can no longer serve historical credits when a required earlier stage is gone. Use a full source for complete settlement history.

After committee replacement, supply the independently approved plan pin and signed lineage with your genesis pin when streaming. The gateway verifies the transition history. See [operating steps](NETWORK-20.md) for storage, recovery and supported profiles.

## Native signed transfers on loopback

The optional Rust gateway accepts **oth_submitVerified** at POST /rpc. Parameters are the last verified tip as 64 lowercase hex characters and an array of 1 to 48 signed Suite 04 transfers for that network. Each successful response includes previousTip, ordered ids and a newly verified head. Clients must pin genesis, verify every ID and reconcile uncertain outcomes before retrying. The ordinary reader accepts only read methods. See the [gateway client and error handling](docs/BUILD-23.md#submit-through-an-independent-rust-gateway).

## Build 23 native reader and gateway

Use a pinned native reader port for these calls. The application server and raw validator RPC have their own route sets. See the [native reader](docs/BUILD-23.md#run-a-separate-verified-reader) for initialization.

The standalone reader and signed gateway also serve GET requests from local programs. The routes are /api/head, /api/validators, /api/supply, /api/mining, /api/blocks, /api/tokens, /api/account/ADDRESS, /api/portfolio/ADDRESS and /api/receipt/ID. Each result includes its verified head. Block and token pages contain up to 25 entries. Use JSON-RPC for cursors. A missing verified source produces HTTP 503. These routes do not unlock a wallet, create sessions or allow browser origins.

Call oth_reconcileTransfers with positional parameters containing one array of 1 to 28 distinct uppercase 64-digit hexadecimal IDs. The reader returns head, oldest and ordered receipts. A finalized row has id, block and summary. An outsideRecentIndex row has id and a null summary. Absence cannot prove nonpayment. Check the original signed transaction and a full archive before deciding to issue anything again.
