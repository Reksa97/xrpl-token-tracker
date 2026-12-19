# XRPL token distribution tracker

React and TypeScript chart for XRPL token holder balances. The page is built
with Vite. A small Node server publishes the built files and the holder JSON.

Collecting snapshots is read-only. The collector never signs or submits a
transaction, and it never reads a seed or a wallet. Tests mock the ledger and
Bithomp. They do not open a websocket and they do not need API keys.

The layout, the collector, snapshot files, and the test setup are described in
[docs/architecture.md](docs/architecture.md).

## Requirements

Node.js 22 or newer. Continuous integration runs on the current Node.js LTS
(the latest Node.js 26 release).

## Install

```sh
npm ci
```

## Scripts

```sh
npm run dev        # Vite on http://localhost:3000
npm test           # unit and integration tests, no network and no keys
npm run lint
npm run typecheck
npm run build      # client/dist
npm run serve      # static server on http://localhost:8000
```

`npm run serve` looks in `client/dist` and then `client/public`.

`npm test` covers the holder math, amount parsing, snapshot filenames, the
static server, the collector, chart text, and the page's names and keyboard
path. Collector tests use an in-memory ledger client. Chart tests render in
happy-dom and stub `fetch`. They do not read the published holders files and
they do not open a socket. A holders file with a non-numeric balance is
rejected. CI runs lint, typecheck, the tests, and the production build. CI
does not deploy.

## Safety

The only XRPL commands the collector can send are `account_lines`, `ledger`,
and `account_tx`. Any other command is refused before it is sent. Set `XRPL`
to use a websocket other than `wss://s2.ripple.com/`. Do not put secrets in
that URL, and do not commit environment files or keys.

The NFT command reads `BITHOMP_API_KEY` from the environment and sends it only
as the `x-bithomp-token` header. The process does not print the key.

## Holder snapshots

`npm run data -- <mode> <token> [ledger]` reads the public ledger. `<token>` is
`ellis` or `parry`. When the token is omitted, ledger modes use `ellis` and
`nft` uses `parry`.

- `process` rebuilds `client/public/<token>-holders.json` from `data/`. It
  does not open a ledger websocket and it sends no ledger command, so the
  rebuild still runs when the endpoint is unreachable. Running it overwrites
  the published holders file.
- `current` stores the validated trust lines for the ledger that was read
- `previous` walks older ledgers, then rebuilds the holders file. An optional
  ledger index starts the walk. `0` is a real index. A partial number such as
  `12abc` is rejected.
- `newest` walks forward until the ledger is missing, stores the validated
  ledger, then rebuilds
- `nft` reads NFT holders and airdrop deliveries. Only `parry` has a collection.

Snapshot files are `<token>-<ledgerIndex>.json`, ordered by ledger index.
Trust lines are requested in pages of 400 and pinned to one ledger index, so a
later page cannot come from a newer ledger. The timestamp is that ledger's
close time. Airdrop history repeats `ledger_index_min`, `ledger_index_max`,
and `forward` on every page. Bithomp NFT pages are followed when the response
includes a `marker`.

Transient ledger and Bithomp failures (`tooBusy`, disconnects, timeouts, HTTP
429 and 5xx) are retried up to 4 times. `ledgerNotFound` is not retried.
Walking backward stops there. Walking forward stores the validated ledger and
stops.

## Amounts

Ledger balances and airdrop values are parsed as exact decimals, including the
scientific form rippled uses for tiny amounts (`-4000000000000000e-26`).
Partial numbers (`12abc`, `1.2.3`), hex, and non-finite values are rejected.
Airdrop totals are summed in decimal arithmetic and then stored as a number,
so `0.1 + 0.2` stays `0.3`. Holder balances in the chart are numbers. A missing
trust line is filled with 0. A stored 0 and a negative balance are kept.

## Chart

Open `http://localhost:3000/?token=parry` or `?token=ellis`. The token name is
not case-sensitive. `?highlight=<address>` adds that holder to the initial
selection when the address exists. The selection count compares selected
addresses with the number of accounts. An empty minimum and maximum means no
amount filter. Clearing both restores the initial selection. An invalid number
marks only the field that is wrong.

## Accessibility

The page works from the keyboard. A skip link moves to the chart. The chart is
in the tab order, and the left and right arrow keys move between snapshots.
The tooltip announces the focused point. A summary under the heading describes
the range, and "Chart data as a table" lists the start, end, lowest, and
highest value of each plotted line.

Text, links, and errors are at least 4.5:1 against the page in both the light
and the dark color scheme. Focus rings, field borders, and chart lines are at
least 3:1. The median and average lines are not white or cyan, so they stay
visible on a light page. The average line is dashed. Holder lines use a
separate palette per scheme.
`client/src/theme.test.ts` checks the ratios against `client/src/index.css`.
