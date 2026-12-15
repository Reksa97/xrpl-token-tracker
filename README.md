# XRPL token distribution tracker

React and TypeScript chart for XRPL token holder balances. The page is built
with Vite. A small Node server publishes the built files and the holder JSON.
Collecting new ledger snapshots is a separate read-only command: it does not
submit transactions or use a wallet.

## Requirements

Node.js 22 or newer. Continuous integration runs on the current Node.js LTS
(Node.js 26).

## Install

```sh
npm ci
```

## Scripts

```sh
npm run dev        # Vite on http://localhost:3000
npm test           # unit tests, no network and no keys
npm run lint
npm run typecheck
npm run build      # client/dist
npm run serve      # static server on http://localhost:8000
```

`npm run serve` looks in `client/dist` and then `client/public`.

## Holder snapshots

`npm run data -- <mode> <token>` reads the public ledger. `<token>` is `ellis`
or `parry`. Modes:

- `process` rebuilds `client/public/<token>-holders.json` from `data/`
- `current` stores the validated trust lines
- `previous` walks older ledgers, then rebuilds the holders file
- `newest` walks forward until the ledger is missing, then rebuilds
- `nft` reads NFT holders and airdrop deliveries. It needs `BITHOMP_API_KEY`
  in the environment. The command does not print the key.

Set `XRPL` to use a websocket endpoint other than `wss://s2.ripple.com/`.
Do not commit environment files or keys.
