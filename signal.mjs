// polynode 5-Minute Market Signal v1.0
//
// Real-time directional signals from Polymarket's 5-minute crypto
// price prediction markets, delivered via polynode WebSocket.
//
// Aggregates settlement flow per market window and emits a rolling
// signal every 5 seconds showing direction + confidence when there's
// clear directional bias. Only actionable BUY/SELL signals are emitted.
//
// Usage:
//   POLYNODE_KEY=pn_live_xxx node signal.mjs
//
// Get a free key:
//   curl -s -X POST https://api.polynode.dev/v1/keys \
//     -H "Content-Type: application/json" -d '{"name":"signals"}'

import WebSocket from 'ws';

const API_KEY = process.env.POLYNODE_KEY;
if (!API_KEY) {
  console.error('Set POLYNODE_KEY env var. Get one free:');
  console.error('  curl -s -X POST https://api.polynode.dev/v1/keys \\');
  console.error('    -H "Content-Type: application/json" -d \'{"name":"signals"}\'');
  process.exit(1);
}

const ASSETS = {
  btc: { token: 'SOL', note: 'BTC momentum -> SOL (risk-on correlation)' },
  eth: { token: 'SOL', note: 'ETH momentum -> SOL (risk-on correlation)' },
  sol: { token: 'SOL', note: 'direct SOL signal' },
};

const windows = new Map();
const lastEmit = new Map();

function parseAsset(q, slug) {
  q = (q || '').toLowerCase();
  slug = (slug || '').toLowerCase();
  if (slug.includes('btc-updown') || q.includes('bitcoin up or down')) return 'btc';
  if (slug.includes('eth-updown') || q.includes('ethereum up or down')) return 'eth';
  if (slug.includes('sol-updown') || q.includes('solana up or down')) return 'sol';
  return null;
}

function is5m(slug) {
  return (slug || '').toLowerCase().includes('-5m-');
}

setInterval(() => {
  const now = Date.now();
  for (const [slug, w] of windows) {
    if (now - w.lastSeen > 90000) {
      windows.delete(slug);
      lastEmit.delete(slug);
      continue;
    }
    const total = w.up + w.down;
    if (total < 5) continue;
    const upRatio = w.up / total;
    let direction, confidence;
    if (upRatio >= 0.65) {
      direction = 'BUY';
      confidence = upRatio >= 0.8 ? 'high' : 'medium';
    } else if (upRatio <= 0.35) {
      direction = 'SELL';
      confidence = upRatio <= 0.2 ? 'high' : 'medium';
    } else {
      continue;
    }
    const prev = lastEmit.get(slug);
    if (prev && prev.dir === direction && prev.up === w.up && prev.down === w.down) continue;
    lastEmit.set(slug, { dir: direction, up: w.up, down: w.down });
    const info = ASSETS[w.asset];
    console.log(JSON.stringify({
      timestamp: new Date().toISOString(),
      signal: direction,
      asset: w.asset.toUpperCase(),
      trade_token: info.token,
      chain: 'solana',
      market: w.question,
      flow: { up: w.up, down: w.down, total },
      bias: Math.round(upRatio * 100) + '% up',
      confidence,
      note: info.note,
    }));
  }
}, 5000);

let ws, reconnectDelay = 1000;

function connect() {
  ws = new WebSocket('wss://ws.polynode.dev/ws?key=' + API_KEY);
  ws.on('open', () => {
    console.error('[polynode] connected');
    reconnectDelay = 1000;
    ws.send(JSON.stringify({ action: 'subscribe', type: 'settlements' }));
  });
  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type === 'subscribed') {
      console.error('[polynode] live -- watching BTC, ETH, SOL 5-minute markets');
      return;
    }
    const events = msg.events || (msg.data ? [msg] : []);
    for (const evt of events) {
      const d = evt.data || evt;
      const question = d.market_question || d.question || d.event_title || '';
      const slug = d.event_slug || d.market_slug || '';
      const asset = parseAsset(question, slug);
      if (!asset || !is5m(slug)) continue;
      const side = d.side || '';
      const outcome = d.outcome || d.winner || '';
      let dir = null;
      if (outcome === 'Up' || outcome === 'YES' || side === 'BUY') dir = 'up';
      else if (outcome === 'Down' || outcome === 'NO' || side === 'SELL') dir = 'down';
      if (!dir) continue;
      if (!windows.has(slug)) {
        windows.set(slug, { asset, question: question.slice(0, 80), up: 0, down: 0, lastSeen: Date.now() });
      }
      const w = windows.get(slug);
      if (dir === 'up') w.up++; else w.down++;
      w.lastSeen = Date.now();
    }
  });
  ws.on('close', () => {
    console.error('[polynode] reconnecting in ' + reconnectDelay + 'ms...');
    setTimeout(connect, reconnectDelay);
    reconnectDelay = Math.min(reconnectDelay * 2, 30000);
  });
  ws.on('error', (e) => console.error('[polynode] error: ' + e.message));
}

console.error('[polynode] 5-Min Market Signal v1.0');
console.error('[polynode] prediction market flow -> DEX trading alpha');
console.error('[polynode] updates every 5s -- only actionable BUY/SELL');
console.error('');
connect();
