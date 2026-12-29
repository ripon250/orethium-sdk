# Orethium reader clients for Python and PHP

Use [Python](orethium.py) or [PHP](orethium.php) to read a self-hosted Orethium test network and create unsigned payment requests. Both examples use the same HTTP GET endpoints. Neither example imports a private key, collects a password, signs a message, grants access or broadcasts a transaction.

## Connect to your own reader

1. Start a local node and its separate verifying reader with [the preview launcher](../Start-Preview.cmd) or follow the [operator guide](../LOCAL-NETWORK.md). The reader's default address is `http://127.0.0.1:19749`.
2. Get the installation's genesis hash and network ID independently from its approved operator records. Each is a distinct 64-character lowercase hex value. Keep these pins separate from web forms, incoming requests and untrusted URLs. Reconfirm them after creating a new ledger.
3. In a terminal at the extracted project root, set the values below. Replace the placeholder strings before running the examples.

```powershell
$env:OTH_GENESIS = 'YOUR_APPROVED_GENESIS_HASH'
$env:OTH_NETWORK = 'YOUR_APPROVED_NETWORK_ID'
$env:OTH_READER_PORT = '19749'
$address = 'YOUR_MIXED_CASE_OTH_ADDRESS'
$transaction = 'YOUR_64_CHARACTER_TRANSACTION_ID'
```

Python 3.10 or newer requires only its standard library. Use a 64-bit PHP 8.2 or newer CLI with HTTP streams enabled. No package installation is necessary. Python's `-B` flag prevents writing bytecode caches. Keep this code outside a publicly served web directory.

## Check connectivity and read records

```powershell
python -B sdk/orethium.py network
python -B sdk/orethium.py portfolio $address
python -B sdk/orethium.py resolve orchard.oth
python -B sdk/orethium.py transaction $transaction
```

```powershell
php sdk/orethium.php network
php sdk/orethium.php portfolio $address
php sdk/orethium.php resolve orchard.oth
php sdk/orethium.php transaction $transaction
```

Use a name already registered on your local installation. The example `orchard.oth` does not exist automatically. Name resolution needs v0.10.0 or later. Never lowercase a wallet address. Name revisions and transaction IDs are distinct from addresses.

| Operation | Data to check |
| --- | --- |
| `network` | The reader must be connected, read-only and match both pins, suite 04 and six decimals. Devnet requires three votes from four validators. The isolated testnet requires five votes from seven. Older readers that omit the profile can only report a four-validator devnet. A writable node is refused. |
| `portfolio ADDRESS [OFFSET]` | Native liquid OTH, bonded OTH, issued-token balances, NFT count and next token offset. Up to 100 token rows are returned at once. Pass `tokens.nextOffset` to read the next page until it is null. Restart paging if the tip changes. Reserved funds in other contracts require separate accounting. |
| `resolve NAME` | Owner, expiry and revision. Display the full owner before any payment. If integrating a separate signer for a named payment, bind that exact revision and address in its `sendName` action. |
| `transaction ID` | The reader's verified receipt, action, signing identity, height, block hash and number of votes. A merchant must independently match the destination, asset, amount, reference and payment action, and avoid duplicate credits. |

Amounts are integers in micro-OTH. One OTH is 1,000,000 micro-OTH. Check the reader's block height and tip against your own operational records if you need confirmation of freshness. Checkpoint matching and the reader's verified flag do not perform independent signature verification in these clients. The connected reader verifies and replays the chain. A dishonest local process can return invented data. For independent replay see [snapshot verification](../services/snapshot.mjs).

For an `atomicTransfer` or `atomicPayout` receipt, wait for `paymentStatus` to become `settled`. Check the credit in `settlementHeight` and match its block hash with `settlementHash`. A staged receipt proves inclusion only. Earlier instructions can stay on the chain without ever transferring money. Never fulfill an invoice from a staged receipt.

## Create an unsigned payment request

These commands each print a payment request for 1.25 test OTH expiring after 15 minutes. Use a unique reference on each new order.

```powershell
python -B sdk/orethium.py request $address 1250000 ORDER_8021 15
php sdk/orethium.php request $address 1250000 ORDER_8022 15
```

To create an importable file in Windows PowerShell, use UTF-8 without a byte-order mark. Choose an unused filename.

```powershell
$packet = python -B sdk/orethium.py request $address 1250000 ORDER_8023 15
if ($LASTEXITCODE -ne 0) { throw 'No valid payment request was created' }
$path = Join-Path (Get-Location) 'ORDER_8023.json'
if (Test-Path -LiteralPath $path) { throw 'Choose an unused filename' }
[IO.File]::WriteAllText($path, ($packet -join [Environment]::NewLine), [Text.UTF8Encoding]::new($false))
```

Open [Wallet requests](http://127.0.0.1:19748/connect) and inspect the JSON using **Review a request**. A request contains the format `OTH-PAY-1`, network, recipient, integer amount, reference and absolute expiration in milliseconds. The address is checked by the local reader. An unsigned request does not authenticate its creator. Confirm the details through a trusted channel before deciding whether to sign. Creating, saving or reading a request never pays the invoice.

Use 4 through 48 ASCII letters, digits, underscores or hyphens for the reference. Use a whole number of minutes from 1 through 1,440. A network mismatch, a stale name, an invalid address or a disconnected reader produces a nonzero command exit. Each client uses a fixed loopback host, a five-second socket timeout, a four MiB response cap and no redirect following.

## Embed the class

From the project root, a Python application can import the SDK without a command wrapper.

```python
import os
from sdk.orethium import Orethium

reader = Orethium(os.environ["OTH_GENESIS"], os.environ["OTH_NETWORK"])
result = reader.portfolio(os.environ["MERCHANT_ADDRESS"])
print(result["native"]["liquid"])
```

PHP applications can load the same read-only functionality without executing the CLI.

```php
<?php
declare(strict_types=1);
require __DIR__.'/sdk/orethium.php';

$reader = new OrethiumReader((string) getenv('OTH_GENESIS'), (string) getenv('OTH_NETWORK'));
$result = $reader->portfolio((string) getenv('MERCHANT_ADDRESS'));
echo $result['native']['liquid'], PHP_EOL;
```

The class constructors take an optional third argument for the local reader port. Pass only configuration you control. The CLI examples read `OTH_READER_PORT` automatically.

## Submit signed actions through the native Rust gateway

Start `oth gateway GENESIS_PIN SOURCE_PORTS 19780` with the trusted genesis hash and a comma-separated list of local validator RPC ports. The TypeScript client connects only to loopback. Keep the gateway private. The read-only `oth reader` endpoint rejects writes.

`NativeGateway.submitVerified(head, signed)` remains limited to ordinary native transfers. Build 23 adds `NativeGateway.submitActions(head, signed)` for the following allowlist. Both methods accept 1–48 already-signed Suite 04 transactions and require the exact current tip. Every action must include the installation's `network` ID. Check the full recipient addresses on the signing device.

| Action | Additional fields |
| --- | --- |
| `transfer` | `to`, positive `amount` in micro-OTH and optional `memo` |
| `multiTransfer` | Nonempty `payments` array of distinct `{to, amount}` rows and optional `memo` |
| `stake`, `unstake` | `validator` seat number and positive `amount` in micro-OTH |
| `claimRewards` | No additional fields |
| `sendToken` | Issued-token `symbol`, `to` and positive `amount` in the token's smallest units |
| `mine` | Current `epoch` and unsigned 32-bit `solution`. At most one mining claim per submitted block |

The caller supplies a reviewed transaction list from a wallet and the head used to prepare it. Save the IDs before calling the gateway. This helper never requests a private key.

~~~ts
import {NativeGateway, type NativeHead} from './native.ts';
import type {Tx} from './index.mjs';

async function broadcast(pin:string, reviewedHead:NativeHead, signed:readonly Tx[]) {
  const gateway = new NativeGateway(pin, 19780);
  const head = await gateway.head();
  if (head.tip !== reviewedHead.tip || head.network !== reviewedHead.network) {
    throw Error('Refresh the review against the new tip');
  }
  const receipt = await gateway.submitActions(reviewedHead, signed);
  return {height:receipt.head.height, tip:receipt.head.tip, ids:receipt.ids};
}
~~~

The wire method is `oth_submitActions` with parameters `[tip, signedTransactions]`. The legacy method is `oth_submitVerified`. Each checks the submitted intent IDs against the finalized batch in order. The Rust gateway verifies execution, hybrid signatures and the returned certificate. The TypeScript client checks the configured genesis, network, previous tip, successor height and transaction count. The SDK checks action shape before sending. The validator also enforces active payout limits, balances, proof difficulty and authorization rules.

A timeout, disconnect or mismatched reply leaves the outcome uncertain. Reconcile the exact original IDs before retrying. A tip check applies to this gateway request and adds no expiry to the signatures. Protect signed files as bearer authorizations.

## Reconcile a batch at one verified tip

~~~ts
import {NativeReader} from './native.ts';
const reader = new NativeReader(trustedGenesis, 19779);
const {head, receipts} = await reader.reconcileTransfers(originalIds);
for (const item of receipts) {
  if (item.status === 'finalized') {
    console.log(item.id, item.block.height, head.tip);
  } else {
    console.log(item.id, 'Check the original ID on a full archive');
  }
}
~~~

Pass one to 28 distinct IDs saved before sending. This fits a compact request inside the reader's 2,047-byte frame. For larger batches, query subsequent groups and compare tips. Results preserve request order. The local reader executes one search of its bounded certified history. An absent item cannot justify resubmission. Authenticate the executable and provision the genesis digest independently before using the SDK.
