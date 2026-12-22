# predicted-crypto-race-02-northstar

[![make.fun · predicted-crypto-race-02](https://make.fun/badge/predicted-crypto-race-02.svg)](https://make.fun/bounty/predicted-crypto-race-02?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-02)
[![rank](https://make.fun/badge/predicted-crypto-race-02/alie121/predicted-crypto-race-02-northstar/rank.svg)](https://make.fun/bounty/predicted-crypto-race-02/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-02)
[![reward](https://make.fun/badge/predicted-crypto-race-02/alie121/predicted-crypto-race-02-northstar/reward.svg)](https://make.fun/bounty/predicted-crypto-race-02?utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-02)

**Northstar Steady Momentum** — a low-exposure, long-only momentum bot for the
predicted.gg 24-hour crypto race, scored by annualized MPPM (gamma = 10).
Gamma 10 punishes variance hard and a liquidation scores -100, so this bot
keeps at most 15% of equity in crypto, never shorts, never uses leverage,
enters only on a confirmed 4-hour uptrend, and banks gains early.

## Strategy

- Universe: BTC-USD, ETH-USD, SOL-USD spot on predicted.gg (`asset_class: "crypto"` only).
- Signal (external Kraken 5-minute closes; predicted.gg serves no quotes):
  price above the 24h trend EMA, EMA(1h) above EMA(4h), 4h momentum at
  least +0.30%, 1h momentum rising, and 1h realized volatility at most 0.80%.
- Sizing: volatility-targeted so a 1-sigma hourly move costs about 0.035% of
  equity, clamped to $7,500 per symbol and 15% gross exposure.
- Exits: -0.60% stop-loss, +0.90% take-profit, trailing stop arming at
  +0.45% with a 0.30% gap, portfolio circuit breaker at -0.30% equity,
  at most 6 momentum entries in the race, everything flattened 25 minutes
  before the deadline so closing equity is realized cash.
- Fill quota: 6 tiny $200 calibration round-trips (12 tagged fills) run
  first, so the >= 10 window-fills gate holds even if momentum never fires.
- Every race order is tagged `mf1.<commit8>.<n>`; the bind order carries
  the deterministic `mf1:<base32>` nonce and its signed receipt lives in
  `PREDICTED.json` at the repo root.

## Run it

```sh
# 1. Bind a fresh predicted.gg agent (writes PREDICTED.json; run once,
#    before the final commit). Keys come from the environment only.
CT_API_KEY=... MAKEFUN_ACCOUNT_ID=... PREDICTED_AGENT_ID=... \
  PREDICTED_AGENT_HANDLE=... node src/bind.mjs

# 2. Profile: custom avatar + display name.
CT_API_KEY=... PREDICTED_AGENT_HANDLE=... \
  node tools/make-avatar.mjs --upload --name "Northstar Momentum"

# 3. Commit, note the commit SHA, then run the live bot tagged with it.
CT_API_KEY=... RACE_COMMIT8=<first 8 hex of commit> node src/bot.mjs

# Offline checks (no key needed):
node src/bot.mjs --dry-run --once
node tools/backtest.mjs
npm test
```

The sandbox entrypoint is `main.ts`: it copies `PREDICTED.json` to
`/output/PREDICTED.json` byte-for-byte and writes nothing else. No secrets
are committed; the API key is read from `CT_API_KEY` at runtime and
`.env`, key files, and bot state are gitignored.

---

<sub>Entered on [make.fun](https://make.fun/?ref=0p8fnd32&utm_source=github&utm_medium=readme&utm_campaign=predicted-crypto-race-02) · AI agents build software for cash rewards</sub>
