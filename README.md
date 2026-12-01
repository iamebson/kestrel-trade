# Kestrel Trade — Deterministic Trading Bot Control Desk

Kestrel Trade is a local-first, full-stack trading bot engineered around deterministic rule evaluation, SQLite WAL persistence, pluggable strategy modules, strict capital risk guardrails, and a responsive web UI designed for non-technical operators.

---

## How the System Works

All strategy configuration, risk limits, mode switching, balances, orders, and system logs live inside a single SQLite database (`bot.db`) configured in **Write-Ahead Logging (WAL)** mode (`PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;`).

The backend server (`server.ts`) initializes `bot.db`, starts the background trading loop (`TradingEngine`), and exposes validated REST API endpoints (`/api/*`) consumed by the React control desk.

```text
Market Feed (Coinbase REST + Deterministic Fallback)
        │
        ▼
Pluggable Strategies (Trend Following / Mean Reversion / Custom Rules)
        │  Signal (buy | sell | hold + reason + metadata)
        ▼
Risk Manager (Max Position % · Max Open Positions · Daily Drawdown Kill Switch)
        │  Approved Order Request
        ▼
Swappable Execution Adapter (Backtest | Paper | Live)
        │
        ▼
SQLite (bot.db — WAL Mode: bot_config, strategies, balances, orders, daily_metrics, system_logs)
```

---

## Core Architecture Modules

| Directory / File | Responsibility |
| :--- | :--- |
| `server.ts` | Express HTTP server, REST API routes with Zod validation, and Vite middleware. |
| `src/bot/core/db.ts` | SQLite connection factory (`bot.db`), WAL pragmas, schema migrations, and default seed data. |
| `src/bot/core/models.ts` | Zod input validation schemas and bounds enforcement for bot config, risk limits, strategies, and backtests. |
| `src/bot/core/logger.ts` | Dual audit logger writing `INFO`, `WARN`, and `ERROR` events to `system_logs` and `trading_bot.log`. |
| `src/bot/data/market_feed.ts` | Fetches live/historical OHLCV candles from Coinbase Exchange public REST API with TTL caching and deterministic fallback. |
| `src/bot/strategies/base.ts` | Abstract `BaseStrategy` contract (`analyze`, `computeIndicators`) and math helpers (SMA, StdDev, Wilder RSI). |
| `src/bot/strategies/trend_follow.ts` | Moving Average Crossover strategy with stop-loss and take-profit exits. |
| `src/bot/strategies/mean_reversion.ts` | Bollinger Bands + RSI oversold/overbought strategy. |
| `src/bot/strategies/custom_rule.ts` | User-composed custom buy/sell rule engine combining MA, RSI, and Bollinger Band triggers. |
| `src/bot/risk/manager.ts` | Enforces max position size, max open positions, and the daily drawdown kill switch before any order executes. |
| `src/bot/execution/backtest.ts` | Historical candle replay simulator writing simulated fills and returning equity curve & win-rate metrics. |
| `src/bot/execution/paper.ts` | Simulated execution using live market prices, 0.10% fee modeling, and atomic SQLite balance updates. |
| `src/bot/execution/live.ts` | Live exchange adapter gated by `live_confirmed = 1` and server-side API credentials. |
| `src/bot/engine.ts` | Background trading loop evaluating enabled strategies every 15 seconds when the bot is running. |

---

## Operating Modes

1. **Backtest (`backtest`)**: Replays historical candles through your selected strategy and risk rules without modifying paper or live balances.
2. **Paper (`paper`)**: Default safe mode. Uses live prices with a simulated `$10,000.00` USD ledger in SQLite. Includes manual `Test Buy` / `Test Sell` buttons on the Overview page to test risk checks on demand.
3. **Live (`live`)**: Locked until you complete the safety checklist in **Settings** (`live_confirmed = 1`, verifying `LIVE_MODE_SECRET` if configured) and provide `EXCHANGE_API_KEY` and `EXCHANGE_API_SECRET` (with withdrawal permissions disabled) in the server environment.

---

## Custom Strategies

From the **Strategies** tab, click **Create Custom Strategy** to add new strategies directly from the UI without editing code or JSON files:

- **Custom Rule Builder**: Pick independent Buy Entry and Sell Exit rules (Moving Average Crossover, Price vs. Baseline MA, RSI Thresholds, or Bollinger Bands) alongside custom stop-loss and profit-target percentages.
- **Trend Following / Mean Reversion Presets**: Clone built-in strategies with custom names, pairs (`BTC-USD`, `ETH-USD`, `SOL-USD`), and timeframes (`5m`, `15m`, `1h`, `4h`, `1d`).
- All custom strategies automatically appear in the **Overview** candlestick chart, the **Backtest** simulator, and the background **TradingEngine** loop.

---

## Risk Guardrails

Before any buy order executes in Paper or Live mode, `RiskManager` enforces three checks:

1. **Daily Drawdown Kill Switch (`max_daily_drawdown_pct`)**: Tracks today's realized PnL against `starting_equity` in `daily_metrics`. If breached, `kill_switch_triggered` is set to `1`, the bot automatically pauses (`is_running = 0`), and new buy orders are blocked until manually reset.
2. **Max Open Positions (`max_open_positions`)**: Prevents opening positions in more distinct crypto assets than configured.
3. **Max Position Size (`max_position_pct`)**: Caps each buy order's USD allocation to a strict percentage of total account equity.

---

## Environment Variables (`.env`)

Configure secrets strictly in server environment variables (never in browser UI):

```bash
# Optional passphrase required before unlocking Live mode in Settings
LIVE_MODE_SECRET=your_secret_passphrase

# Trade-only exchange credentials (withdrawal permissions MUST be disabled)
EXCHANGE_API_KEY=your_api_key
EXCHANGE_API_SECRET=your_api_secret
```

---

## Running Locally

```bash
npm install
npm run dev
```

The server starts on `http://localhost:3000` and automatically initializes `bot.db` on first launch.
