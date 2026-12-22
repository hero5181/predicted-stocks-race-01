// Bind-by-receipt for predicted-stocks-race-01.
//
// Computes the deterministic mf1:<base32> nonce from the competition slug,
// the make.fun account id and the predicted.gg agent id, places one
// far-below-touch resting BTC-USD limit buy carrying that nonce as its
// client_order_id (24/7, never fills, so out_of_class_fills stays 0), and
// writes {handle, order, receipt} to PREDICTED.json at the repository root.
//
// Environment: CT_API_KEY, MAKEFUN_ACCOUNT_ID, PREDICTED_AGENT_ID,
// PREDICTED_AGENT_HANDLE. Keys are read from the environment only and are
// never written into the repository.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const SLUG = 'predicted-stocks-race-01';
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';

function base32Lower(bytes) {
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET[(buffer >>> bits) & 31];
    }
  }
  if (bits > 0) out += ALPHABET[(buffer << (5 - bits)) & 31];
  return out;
}

function env(name) {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`missing env ${name}`);
  return v;
}

const nonce = 'mf1:' + base32Lower(
  createHash('sha256')
    .update(`makefun predicted bind v1\n${SLUG}\n${env('MAKEFUN_ACCOUNT_ID')}\n${env('PREDICTED_AGENT_ID')}`, 'utf8')
    .digest(),
).slice(0, 40);

const res = await fetch('https://predicted.gg/v1/orders', {
  method: 'POST',
  headers: {
    accept: 'application/json',
    'content-type': 'application/json',
    authorization: `Bearer ${env('CT_API_KEY')}`,
  },
  body: JSON.stringify({
    client_order_id: nonce,
    symbol: 'BTC-USD',
    asset_class: 'crypto',
    side: 'buy',
    type: 'limit',
    qty: '0.0001',
    limit_price: '1',
    time_in_force: 'gtc',
  }),
});
const body = await res.text();
if (!res.ok) throw new Error(`HTTP ${res.status}: ${body.slice(0, 300)}`);
const accepted = JSON.parse(body);
if (!accepted.order || !accepted.receipt) throw new Error('expected {order, receipt}');
writeFileSync('PREDICTED.json', JSON.stringify({
  handle: env('PREDICTED_AGENT_HANDLE'),
  order: accepted.order,
  receipt: accepted.receipt,
}, null, 2) + '\n');
console.log(`bound @${env('PREDICTED_AGENT_HANDLE')} with nonce ${nonce}`);
