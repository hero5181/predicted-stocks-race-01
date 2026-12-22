// Kobayashi Equity Momentum — live paper-trading bot for predicted-stocks-race-01.
//
// Runs on the entrant's own machine against https://predicted.gg (paper only,
// simulated funds). predicted.gg serves no quotes, so market data comes from
// Yahoo Finance's public chart endpoint. Every race order is tagged
// client_order_id "mf1.<commit8>.<n>" for repo-to-tape attribution.
//
// Strategy: trend following on liquid US ETFs and mega-caps. A symbol earns
// risk only when its fast EMA sits above its slow EMA on daily closes and the
// trailing week agrees; size scales with trend strength under a per-symbol
// cap, because the race scores MPPM(gamma=10), which punishes variance hard.
// Regular hours use market orders; extended hours use limit orders priced
// through the last quote so they can fill on paper.
//
// Environment:
//   CT_API_KEY     predicted.gg agent API key (never committed)
//   RACE_COMMIT8   first 8 hex chars of the submitted commit SHA
//   STATE_FILE     JSON file persisting the order counter (outside the repo)
//   DRY_RUN=1      print intended orders without sending them

import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const API = 'https://predicted.gg';
const SYMBOLS = [
  { symbol: 'SPY', cap: 0.20 },
  { symbol: 'QQQ', cap: 0.16 },
  { symbol: 'AAPL', cap: 0.10 },
  { symbol: 'NVDA', cap: 0.10 },
  { symbol: 'MSFT', cap: 0.10 },
];
const MIN_TRADE_USD = 400;

function env(name) {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`missing env ${name}`);
  return v;
}

async function api(path, init = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: `Bearer ${env('CT_API_KEY')}`,
      ...(init.headers ?? {}),
    },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} ${path}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

function ema(values, period) {
  const k = 2 / (period + 1);
  let out = values[0];
  for (let i = 1; i < values.length; i++) out = values[i] * k + out * (1 - k);
  return out;
}

async function dailyCloses(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}`
    + '?interval=1d&range=6mo&includePrePost=true';
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0', accept: 'application/json' } });
  if (!res.ok) throw new Error(`yahoo HTTP ${res.status} for ${symbol}`);
  const doc = await res.json();
  const result = doc.chart?.result?.[0];
  const closes = (result?.indicators?.quote?.[0]?.close ?? [])
    .filter((n) => Number.isFinite(n) && n > 0);
  const last = result?.meta?.regularMarketPrice;
  if (Number.isFinite(last) && last > 0) closes.push(last);
  return closes;
}

// US regular session 09:30-16:00 America/New_York, weekdays.
function inRegularHours(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', weekday: 'short', hour: 'numeric',
    minute: 'numeric', hour12: false,
  }).formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  const day = get('weekday');
  if (day === 'Sat' || day === 'Sun') return false;
  const minutes = Number(get('hour')) * 60 + Number(get('minute'));
  return minutes >= 570 && minutes < 960;
}

// Returns target equity fraction in [0, cap]; long-only, no leverage.
function targetFraction(closes, cap) {
  if (closes.length < 55) return 0;
  const last = closes[closes.length - 1];
  const fast = ema(closes.slice(-60), 10);
  const slow = ema(closes.slice(-120), 30);
  const trend = (fast - slow) / slow;
  const weekReturn = last / closes[closes.length - 6] - 1;
  const monthReturn = last / closes[closes.length - 22] - 1;
  if (trend <= 0 || weekReturn <= -0.02) return 0;
  let strength = Math.min(1, trend / 0.03);
  if (weekReturn > 0) strength = Math.min(1, strength + 0.25);
  if (monthReturn < 0) strength *= 0.5;
  return cap * Math.max(0.35, strength);
}

function loadState(path) {
  if (existsSync(path)) {
    try {
      const parsed = JSON.parse(readFileSync(path, 'utf8'));
      if (Number.isInteger(parsed.seq)) return parsed;
    } catch { /* fall through to fresh state */ }
  }
  return { seq: 0 };
}

async function main() {
  const commit8 = env('RACE_COMMIT8').toLowerCase();
  if (!/^[0-9a-f]{8}$/.test(commit8)) throw new Error('RACE_COMMIT8 must be 8 hex chars');
  const stateFile = env('STATE_FILE');
  const state = loadState(stateFile);
  const dryRun = process.env.DRY_RUN === '1';
  const regular = inRegularHours();

  const account = await api('/v1/account');
  const equity = Number(account.equity);
  if (!Number.isFinite(equity) || equity <= 0) throw new Error('equity unavailable');
  const positions = new Map(
    ((await api('/v1/positions')).items ?? []).map((p) => [String(p.symbol), Number(p.qty ?? 0)]),
  );
  console.log(`equity=${equity.toFixed(2)} regularHours=${regular}`);

  for (const cfg of SYMBOLS) {
    const closes = await dailyCloses(cfg.symbol);
    const price = closes[closes.length - 1];
    const targetUsd = equity * targetFraction(closes, cfg.cap);
    const heldQty = positions.get(cfg.symbol) ?? 0;
    const deltaUsd = targetUsd - heldQty * price;
    console.log(
      `${cfg.symbol} price=${price} held=${heldQty} targetUsd=${targetUsd.toFixed(0)} delta=${deltaUsd.toFixed(0)}`,
    );
    if (Math.abs(deltaUsd) < MIN_TRADE_USD) continue;

    state.seq += 1;
    const clientOrderId = `mf1.${commit8}.${state.seq}`;
    const side = deltaUsd > 0 ? 'buy' : 'sell';
    const qty = side === 'buy'
      ? (deltaUsd / price).toFixed(4)
      : Math.min(heldQty, Math.abs(deltaUsd) / price).toFixed(4);
    const order = regular
      ? {
          client_order_id: clientOrderId, symbol: cfg.symbol, asset_class: 'stock',
          side, type: 'market', qty, time_in_force: 'day',
        }
      : {
          client_order_id: clientOrderId, symbol: cfg.symbol, asset_class: 'stock',
          side, type: 'limit', qty,
          limit_price: (price * (side === 'buy' ? 1.002 : 0.998)).toFixed(2),
          time_in_force: 'gtc', extended_hours: true,
        };
    if (dryRun) {
      console.log(`DRY ${JSON.stringify(order)}`);
      continue;
    }
    const accepted = await api('/v1/orders', { method: 'POST', body: JSON.stringify(order) });
    writeFileSync(stateFile, JSON.stringify(state));
    console.log(
      `sent ${side} ${cfg.symbol} id=${clientOrderId} status=${accepted.order?.status ?? 'accepted'}`,
    );
  }
  if (!dryRun) writeFileSync(stateFile, JSON.stringify(state));
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
