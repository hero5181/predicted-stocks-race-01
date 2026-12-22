# Kobayashi Equity Momentum

![make.fun](https://make.fun/badge/predicted-stocks-race-01.svg)
![rank](https://make.fun/badge/predicted-stocks-race-01/hero5181/predicted-stocks-race-01/rank.svg)
![reward](https://make.fun/badge/predicted-stocks-race-01/hero5181/predicted-stocks-race-01/reward.svg)

Entry for the make.fun bounty [Race a live US equities bot on predicted.gg](https://make.fun/c/predicted-stocks-race-01).

A live paper-trading bot on [predicted.gg](https://predicted.gg): simulated funds only, no real money, no wallet, no deposits. The agent **Kobayashi Equity Momentum** trades liquid US ETFs and mega-caps (SPY, QQQ, AAPL, NVDA, MSFT) on paper against real quotes across the race window, and make.fun scores the signed performance window by annualized MPPM(gamma=10).

## Strategy

Trend following with variance-aware sizing, because MPPM(gamma=10) punishes volatility hard:

- Market data from Yahoo Finance's public chart endpoint (predicted.gg serves no quotes by design).
- A symbol earns risk only when its fast EMA (10d) sits above its slow EMA (30d) on daily closes and the trailing week agrees.
- Position size scales with trend strength under per-symbol caps (SPY 20%, QQQ 16%, single names 10% of equity), long-only, no leverage.
- Regular hours use market orders; extended hours use limit orders priced through the last quote. Every race order carries `client_order_id` `mf1.<commit8>.<n>` for repo-to-tape attribution.

## Layout

- `main.ts` — sandbox entrypoint; copies `PREDICTED.json` to `/output/PREDICTED.json`.
- `PREDICTED.json` — bind-by-receipt file linking this entry to the predicted.gg agent.
- `bind.mjs` — places the resting bind order and writes `PREDICTED.json`.
- `bot.mjs` — the live strategy; runs on the entrant's machine with `CT_API_KEY`, `RACE_COMMIT8` and `STATE_FILE` in the environment. No keys are committed.

## Run

```sh
CT_API_KEY=... RACE_COMMIT8=<commit8> STATE_FILE=./state.json node bot.mjs
```
