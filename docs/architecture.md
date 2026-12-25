# Architecture

The tracker is a static chart plus a separate read-only collector. The page
never talks to the XRP Ledger. The collector never signs or submits a
transaction, and it never reads a seed or a wallet.

## Layout

| Path | Role |
| --- | --- |
| `client/` | Vite and React chart. `npm run dev` serves it at <http://localhost:3000>. |
| `client/public/` | Published files: `<token>-holders.json` and the logo. The chart fetches these. |
| `client/dist/` | Production build from `npm run build`. Not committed. |
| `shared/` | Amount parsing, holder math, chart stats, snapshot filenames, dates, NFT totals. |
| `server/main.ts` | Static server. `npm run serve` listens on port 8000, or `PORT`. |
| `server/data.ts` | Collector command. This is the only entry that opens a ledger websocket. |
| `server/collector.ts` | Modes: `current`, `previous`, `newest`, `process`, `nft`. |
| `server/util/` | Read-only ledger calls, retries, Bithomp, and the NFT walk. |
| `data/` | Ledger snapshots, one JSON file per ledger index. |
| `nft_data/` | NFT holder files. The chart does not read this directory. |

`npm run serve` looks in `client/dist` and then `client/public`. A request that
would leave those directories is refused, including a symlink whose target is
outside them. A file that exists but cannot be read returns an error and the
server keeps running.

## Read-only collection

`npm run data -- <mode> <token> [ledger]` is the collector. `<token>` is
`ellis` or `parry`. When the token is omitted, ledger modes use `ellis` and
`nft` uses `parry`.

Ledger modes connect to `XRPL`, or to `wss://s2.ripple.com/` when that variable
is unset. `process` does not open that connection. Do not put secrets in the
URL. Do not commit environment files or keys.

The only ledger commands the collector can send are `account_lines`, `ledger`,
and `account_tx`. Any other command is refused before it is sent. There is no
`submit`, no signing, and no wallet.

Trust lines are requested in pages of 400 and pinned to the ledger index of
the first page, so a later page cannot come from a newer ledger. The stored
timestamp is that ledger's close time. Airdrop history repeats
`ledger_index_min`, `ledger_index_max`, and `forward` on every page. Bithomp
NFT pages are followed when the response includes a `marker`.

`previous` walks backward by 1,500 ledgers and pauses one second between
ledgers. An optional ledger index starts the walk. `0` is a real index. A
partial number such as `12abc` is rejected. The walk stops when a ledger is
missing. `newest` walks forward until a ledger is missing, stores the
validated ledger, and stops.

Transient ledger and Bithomp failures (`tooBusy`, disconnects, timeouts, HTTP
429 and 5xx) are retried up to 4 times. `ledgerNotFound` is not retried.

The NFT mode reads `BITHOMP_API_KEY` from the environment and sends it only as
the `x-bithomp-token` header. The process does not print the key. Only `parry`
has a collection. The result is
`nft_data/<prefix>-balances-<timestamp>.json`.

## Process run

`process` does not open a ledger websocket and does not send a ledger command.
It reads `data/<token>-*.json` and writes `client/public/<token>-holders.json`.
The rebuild uses only the local snapshot files, so it still runs when the
ledger endpoint is unreachable.

Running `process` overwrites the published holders file. The chart reads that
file. Leave the published files in place unless a new snapshot set should
replace them.

`previous` and `newest` store snapshots and then run the same rebuild.
`current` only stores the validated ledger. It does not rebuild the holders
file.

## Snapshot files

A ledger snapshot is named `<token>-<ledgerIndex>.json`, for example
`data/parry-92868789.json`. Files are ordered by the ledger index in the name,
not by lexicographic order, so `ellis-10.json` stays after `ellis-9.json`.

The collector keeps the `account_lines` result, replaces `lines` with every
page, sets `ledger_index` and `timestamp`, and drops `marker`. The rebuild
requires:

- `timestamp`, the ledger close time in ISO-8601
- `lines[].account`
- `lines[].balance`, the issuer-side decimal string

The issuer balance is the negative of the holder balance. A missing trust line
becomes 0 in the holders file. A stored 0 and a negative balance are kept.
Balances use exact decimal parsing, including rippled's scientific form.

The published holders file has `timestamps`, `accounts`, `startTimestamp`, and
`endTimestamp`. Each account has `now`, `maxHoldings`, and one number per
timestamp. The chart fetches `/ellis-holders.json` or `/parry-holders.json`.

## Development and tests

Node.js 22 or newer. Continuous integration installs the latest Node.js 26
release. `actions/checkout` and `actions/setup-node` are major version 7, so
those actions run on Node.js 24. The job lints, typechecks, runs the tests,
and builds the client. It does not deploy, and this repository has no GitHub
Pages site.

```sh
npm ci
npm run dev          # http://localhost:3000
npm test             # no network and no keys
npm run lint
npm run typecheck
npm run build        # client/dist
npm run serve        # http://localhost:8000
```

`npm test` covers amount parsing, holder math, snapshot filenames, the static
server, retries, the read-only ledger boundary, the collector, and the chart
page. The `process` command is also run as a child process with socket,
HTTP, and websocket calls blocked. Collector failure tests use a local mock
websocket. Other collector tests use an in-memory ledger client. Bithomp
tests use a stand-in `fetch`. Chart tests render in happy-dom and stub
`fetch`, so they do not open a socket and they do not read the published
holders files. The chart rejects a holders file whose accounts are missing
or whose balances are not finite numbers. An NFT page without an NFT list,
or an entry without an owner, is refused. An empty `account_tx` result is
refused the same way as an empty ledger response.

The chart page checks its own colors: text at least 4.5:1 and lines and
controls at least 3:1, in both color schemes. The chart has a name, a text
summary, and a data table. See the Accessibility section in the README.
