# polynode 5-Minute Market Signals

Real-time crypto trading signals derived from Polymarket's 5-minute price prediction markets, delivered through polynode's WebSocket API.

## What this does

Polymarket runs continuous 5-minute prediction markets on crypto prices. "Will BTC be above $104,000 at 3:35 PM?" These markets attract informed traders whose settlement flow reveals directional conviction before spot markets fully price it in.

This script connects to polynode's live settlement stream, aggregates the buy/sell flow per 5-minute market window, and emits a BUY or SELL signal every 5 seconds when there's clear directional bias (65%+ one-sided). Mixed signals are silently skipped.

polynode detects these settlement events 3-5 seconds before on-chain confirmation, giving the signal an additional speed edge.

## Supported assets

- **BTC** 5-minute markets
- **ETH** 5-minute markets
- **SOL** 5-minute markets

All signals map to SOL as the trade token on Solana (BTC/ETH via risk-on correlation, SOL direct).

## Setup

### 1. Get a free polynode API key

No signup required. One key per IP per day.

```bash
curl -s -X POST https://api.polynode.dev/v1/keys \
  -H "Content-Type: application/json" \
  -d '{"name":"5m-signals"}'
```

Save the `api_key` from the response. It's shown only once.

### 2. Install dependencies

```bash
npm install ws
```

### 3. Run the signal script

```bash
POLYNODE_KEY=pn_live_your_key_here node signal.mjs
```

## Output

Signals are emitted as JSON lines to stdout. Logs go to stderr.

```json
{
  "timestamp": "2026-05-12T03:46:52Z",
  "signal": "SELL",
  "asset": "BTC",
  "trade_token": "SOL",
  "chain": "solana",
  "market": "Bitcoin Up or Down - May 12, 10:45AM-10:50AM ET",
  "flow": { "up": 42, "down": 252, "total": 294 },
  "bias": "14% up",
  "confidence": "high",
  "note": "BTC momentum -> SOL (risk-on correlation)"
}
```

### Signal fields

| Field | Description |
|-------|-------------|
| `signal` | `BUY` or `SELL`. Only emitted when flow is 65%+ one-sided. |
| `asset` | Which prediction market generated the signal (BTC, ETH, SOL). |
| `trade_token` | What to trade on the DEX. Currently always SOL. |
| `flow` | Running tally of up vs down settlements in the current 5-min window. |
| `bias` | Percentage of settlements on the "up" side. |
| `confidence` | `high` (80%+ one-sided) or `medium` (65-80%). |

## Trading with OKX Agentic Wallet

This skill is built for the OKX Agentic Wallet trading competition. Execute trades based on signals using the onchainos CLI:

**On BUY signal:**
```bash
onchainos swap execute --from usdc --to sol --readable-amount 10 --chain solana --wallet <addr> --gas-level fast
```

**On SELL signal:**
```bash
onchainos swap execute --from sol --to usdc --readable-amount 0.05 --chain solana --wallet <addr> --gas-level fast
```

Size positions based on the `confidence` field. High confidence = full position, medium = half.

## How it works

```
Polymarket 5-min markets (BTC, ETH, SOL)
        |
polynode infrastructure (3-5s pre-confirmation lead)
        |
wss://ws.polynode.dev/ws  -->  signal.mjs
                                   |
                          aggregate flow per window
                          emit BUY/SELL every 5s
                                   |
                             agent / trader
                                   |
                          onchainos swap execute
                                   |
                          OKX DEX (Solana / X Layer)
```

## Why prediction market flow is a leading indicator

1. 5-minute crypto markets attract sophisticated traders. Their settlement direction reveals near-term price conviction before spot DEXes reflect it.
2. New markets launch every 5 minutes, 24/7. The signal stream is continuous.
3. BTC/ETH 5-minute outcomes correlate strongly with SOL price movement in the same timeframe (risk-on/risk-off dynamics).

## Requirements

- Node.js 18+
- `ws` npm package
- Free polynode API key (supports 1 WebSocket connection, 1 subscription)

For orderbook streaming, wallet tracking, and multi-subscription access, see [polynode.dev](https://polynode.dev).

## OKX OnchainOS Skill

This repo includes a `SKILL.md` file for use as a Claude Code / OnchainOS skill. Install it with:

```bash
npx skills add boshjerns/polynode-5m-signals
```

Or copy `SKILL.md` to your agent's skills directory manually.

## License

MIT
