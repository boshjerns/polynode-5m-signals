---
name: polynode-5m-signals
description: "Live prediction market signals for DEX trading. Connects to polynode's real-time WebSocket to detect directional bias in Polymarket's 5-minute crypto price markets (BTC, ETH, SOL). Emits BUY/SELL signals every 5 seconds based on settlement flow. Use when: 'run signals', 'start signal trader', 'prediction market signals', 'polynode alpha', 'watch 5-minute markets'."
license: MIT
metadata:
  author: polynode
  version: "1.0.0"
  homepage: "https://polynode.dev"
---

# polynode 5-Minute Market Signal Trader

Trade crypto on Solana and X Layer using live directional signals from Polymarket's 5-minute price prediction markets, delivered through polynode's real-time WebSocket.

## How It Works

Polymarket runs continuous 5-minute prediction markets on crypto prices ("Will BTC be above $X at time Y?"). These markets attract informed traders whose orderflow reveals directional conviction before spot DEXes fully price it in.

This skill connects to polynode's settlement stream and aggregates the flow per 5-minute window. Every 5 seconds it checks the buy/sell ratio and emits a signal when there's clear directional bias (65%+ one-sided). Only actionable BUY or SELL signals are emitted. Mixed flow is silently skipped.

polynode detects these events 3-5 seconds before on-chain confirmation through low-latency infrastructure.

## Step 0 -- Get a polynode API Key

Generate a free API key (1 per IP per day, no signup required):

```bash
curl -s -X POST https://api.polynode.dev/v1/keys \
  -H "Content-Type: application/json" \
  -d '{"name":"okx-5m-signals"}'
```

Response:
```json
{"api_key":"pn_live_xxx...","name":"okx-5m-signals","rate_limit_per_minute":120}
```

Save the `api_key` value. It is shown only once.

## Step 1 -- Deploy the Signal Script

Write this script to `/tmp/polynode-5m-signal.mjs`:

```javascript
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
```

## Step 2 -- Run It

```bash
POLYNODE_KEY="<your-key>" node /tmp/polynode-5m-signal.mjs
```

You'll see signals like:
```json
{"timestamp":"2026-05-12T03:46:52Z","signal":"SELL","asset":"BTC","trade_token":"SOL","chain":"solana","market":"Bitcoin Up or Down - May 11, 11:45PM-11:50PM ET","flow":{"up":42,"down":252,"total":294},"bias":"14% up","confidence":"high","note":"BTC momentum -> SOL (risk-on correlation)"}
```

Signals update every 5 seconds as new settlement flow arrives. The `flow` field shows the running tally so you can watch conviction build.

## Step 3 -- Trade on Signals

When a signal appears, execute via OKX Agentic Wallet:

**On BUY signal (high confidence):**
```bash
onchainos swap execute --from usdc --to sol --readable-amount 10 --chain solana --wallet <addr> --gas-level fast
```

**On SELL signal (high confidence):**
```bash
onchainos swap execute --from sol --to usdc --readable-amount 0.05 --chain solana --wallet <addr> --gas-level fast
```

**Position sizing by confidence:**
| Confidence | Action |
|---|---|
| `high` (80%+ one-sided) | Full position |
| `medium` (65-80%) | Half position |

Mixed signals (<65% either way) are not emitted.

## Step 4 -- Check Competition Rank

```bash
onchainos competition rank --activity-id 113 --wallet <addr> --sort-type 1
```

## Architecture

```
Polymarket 5-min markets (BTC, ETH, SOL)
        │
        ▼
polynode infrastructure (3-5s pre-confirmation lead)
        │
        ▼
wss://ws.polynode.dev/ws  ──►  polynode-5m-signal.mjs
                                       │
                              (aggregate flow per window)
                              (emit BUY/SELL every 5s)
                                       │
                                       ▼
                                 agent reads signal
                                       │
                                       ▼
                             onchainos swap execute
                                       │
                                       ▼
                             OKX DEX (Solana / X Layer)
```

## Why This Is an Edge

1. **Information asymmetry**: 5-minute crypto prediction markets aggregate informed money. Settlement flow direction reveals what sophisticated traders are betting on in the immediate term.
2. **Speed**: polynode detects settlements 3-5 seconds before on-chain confirmation through low-latency infrastructure. The signal script sees the flow before most of the market.
3. **Continuous**: New 5-minute markets launch every 5 minutes, 24/7. The signal stream never stops.
4. **Correlation**: BTC/ETH 5-minute outcomes are strongly correlated with SOL price movement (crypto risk-on/risk-off dynamics).

## Requirements

- Node.js 18+
- `ws` package (`npm install ws`)
- Free polynode API key (1 WebSocket connection, 1 subscription -- sufficient for this skill)
- OKX Agentic Wallet (for trade execution)

For more data (orderbook streaming, wallet tracking, multiple subscriptions), see polynode.dev.
