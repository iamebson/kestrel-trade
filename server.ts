import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { getDb, getTodayUtcDate } from './src/bot/core/db.ts';
import { logEvent } from './src/bot/core/logger.ts';
import {
  ALLOWED_SYMBOLS,
  ALLOWED_TIMEFRAMES,
  BacktestRequestSchema,
  BotConfigUpdateSchema,
  CreateStrategySchema,
  LiveConfirmSchema,
  StrategyUpdateSchema,
  validateStrategyParams,
  type AllowedSymbol,
  type AllowedTimeframe,
  type BotConfigRow,
  type DailyMetricRow,
  type OrderRow,
  type StrategyRow,
  type SystemLogRow,
} from './src/bot/core/models.ts';
import { getCandles } from './src/bot/data/market_feed.ts';
import { tradingEngine } from './src/bot/engine.ts';
import { runBacktestSimulation } from './src/bot/execution/backtest.ts';
import { PaperExecutionAdapter } from './src/bot/execution/paper.ts';
import { RiskManager } from './src/bot/risk/manager.ts';
import { getStrategyImpl, listStrategyDefinitions } from './src/bot/strategies/registry.ts';

dotenv.config();

const PORT = 3000;

function timingSafeMatch(input: string, expected: string): boolean {
  const hashA = crypto.createHash('sha256').update(input).digest();
  const hashB = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

async function startServer(): Promise<void> {
  const db = getDb();
  tradingEngine.startLoop();

  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/dashboard', async (req, res) => {
    try {
      const config = db.prepare('SELECT * FROM bot_config WHERE id = 1').get() as BotConfigRow;
      const strategyRows = db.prepare('SELECT * FROM strategies ORDER BY id ASC').all() as StrategyRow[];
      const defs = listStrategyDefinitions();
      const defMap = new Map(defs.map((d) => [d.name, d]));

      const strategies = strategyRows.map((row) => {
        const stratType = row.strategy_type || row.name;
        const def = defMap.get(stratType);
        return {
          ...row,
          strategy_type: stratType,
          is_enabled: row.is_enabled === 1,
          is_custom: row.is_custom === 1,
          params: JSON.parse(row.params_json) as Record<string, number>,
          summary: def?.summary ?? '',
          paramFields: def?.paramFields ?? [],
        };
      });

      const balanceMode = config.bot_mode === 'live' ? 'live' : 'paper';
      const balances = db
        .prepare('SELECT mode, asset, free, locked, updated_at FROM balances WHERE mode = ? ORDER BY asset ASC')
        .all(balanceMode) as { mode: 'paper' | 'live'; asset: string; free: number; locked: number; updated_at: string }[];

      const priceEntries = await Promise.all(
        ALLOWED_SYMBOLS.map(async (sym) => {
          const feed = await getCandles(sym, '15m', 30);
          return [sym, { price: feed.lastPrice, source: feed.source }] as const;
        })
      );

      const latestPrices: Record<string, number> = {};
      let feedSource: 'coinbase' | 'synthetic_feed' = 'coinbase';
      for (const [sym, info] of priceEntries) {
        latestPrices[sym] = info.price;
        if (info.source === 'synthetic_feed') {
          feedSource = 'synthetic_feed';
        }
      }

      let totalEquity = 0;
      const enrichedBalances = balances.map((b) => {
        const totalAmt = b.free + b.locked;
        const unitPrice = b.asset === 'USD' ? 1 : latestPrices[`${b.asset}-USD`] ?? 0;
        const usdValue = Number((totalAmt * unitPrice).toFixed(2));
        totalEquity += usdValue;
        return {
          ...b,
          unitPrice,
          usdValue,
        };
      });
      totalEquity = Number(totalEquity.toFixed(2));

      const today = getTodayUtcDate();
      let dailyMetrics = db
        .prepare('SELECT * FROM daily_metrics WHERE trade_date = ? AND mode = ?')
        .get(today, balanceMode) as DailyMetricRow | undefined;

      if (!dailyMetrics) {
        const initEquity = balanceMode === 'paper' ? Math.max(totalEquity, 10000) : totalEquity;
        db.prepare(
          'INSERT INTO daily_metrics (trade_date, mode, starting_equity, realized_pnl, kill_switch_triggered) VALUES (?, ?, ?, 0.0, 0)'
        ).run(today, balanceMode, initEquity);
        dailyMetrics = {
          trade_date: today,
          mode: balanceMode,
          starting_equity: initEquity,
          realized_pnl: 0,
          kill_switch_triggered: 0,
        };
      }

      const orderFilter = typeof req.query.orderMode === 'string' ? req.query.orderMode : 'all';
      let orders: OrderRow[];
      if (orderFilter === 'paper' || orderFilter === 'live' || orderFilter === 'backtest') {
        orders = db
          .prepare(
            `SELECT o.*, s.display_name as strategy_name
             FROM orders o
             LEFT JOIN strategies s ON s.id = o.strategy_id
             WHERE o.mode = ?
             ORDER BY o.id DESC LIMIT 40`
          )
          .all(orderFilter) as OrderRow[];
      } else {
        orders = db
          .prepare(
            `SELECT o.*, s.display_name as strategy_name
             FROM orders o
             LEFT JOIN strategies s ON s.id = o.strategy_id
             ORDER BY o.id DESC LIMIT 40`
          )
          .all() as OrderRow[];
      }

      const logLevel = typeof req.query.logLevel === 'string' ? req.query.logLevel : 'ALL';
      let logs: SystemLogRow[];
      if (logLevel === 'INFO' || logLevel === 'WARN' || logLevel === 'ERROR') {
        logs = db
          .prepare('SELECT * FROM system_logs WHERE level = ? ORDER BY id DESC LIMIT 60')
          .all(logLevel) as SystemLogRow[];
      } else {
        logs = db.prepare('SELECT * FROM system_logs ORDER BY id DESC LIMIT 60').all() as SystemLogRow[];
      }

      let signals = tradingEngine.getLastSignals();
      if (signals.length === 0) {
        signals = await tradingEngine.evaluateSignalsOnly();
      }

      res.json({
        config: {
          ...config,
          is_running: config.is_running === 1,
          live_confirmed: config.live_confirmed === 1,
        },
        strategies,
        balances: enrichedBalances,
        latestPrices,
        feedSource,
        totalEquity,
        dailyMetrics: {
          ...dailyMetrics,
          kill_switch_triggered: dailyMetrics.kill_switch_triggered === 1,
        },
        orders,
        logs,
        signals,
        envStatus: {
          exchangeKeysConfigured: Boolean(process.env.EXCHANGE_API_KEY?.trim() && process.env.EXCHANGE_API_SECRET?.trim()),
          liveSecretRequired: Boolean(process.env.LIVE_MODE_SECRET?.trim()),
        },
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/config', async (req, res) => {
    try {
      const parsed = BotConfigUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid configuration parameters.' });
        return;
      }

      const current = db.prepare('SELECT * FROM bot_config WHERE id = 1').get() as BotConfigRow;
      const nextMode = parsed.data.bot_mode ?? current.bot_mode;

      if (nextMode === 'live' && current.live_confirmed !== 1) {
        res.status(400).json({
          error: 'Confirm Live Trading safety requirements in Settings before switching to Live mode.',
        });
        return;
      }

      const nextRunning =
        parsed.data.is_running !== undefined
          ? parsed.data.is_running
            ? 1
            : 0
          : nextMode === 'backtest'
          ? 0
          : current.is_running;

      if (nextRunning === 1 && nextMode !== 'backtest') {
        const today = getTodayUtcDate();
        const daily = db
          .prepare('SELECT kill_switch_triggered FROM daily_metrics WHERE trade_date = ? AND mode = ?')
          .get(today, nextMode) as { kill_switch_triggered: number } | undefined;
        if (daily?.kill_switch_triggered === 1) {
          res.status(400).json({
            error: 'Daily drawdown kill switch is active. Reset the kill switch before restarting the bot.',
          });
          return;
        }
      }

      const maxPosPct = parsed.data.max_position_pct ?? current.max_position_pct;
      const maxOpenPos = parsed.data.max_open_positions ?? current.max_open_positions;
      const maxDdPct = parsed.data.max_daily_drawdown_pct ?? current.max_daily_drawdown_pct;

      db.prepare(`
        UPDATE bot_config
        SET bot_mode = ?,
            is_running = ?,
            max_position_pct = ?,
            max_open_positions = ?,
            max_daily_drawdown_pct = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = 1
      `).run(nextMode, nextRunning, maxPosPct, maxOpenPos, maxDdPct);

      logEvent(
        nextMode === 'live' ? 'WARN' : 'INFO',
        'config',
        `Configuration updated: mode=${nextMode}, engine=${nextRunning === 1 ? 'running' : 'paused'}, max_pos=${maxPosPct}%, max_open=${maxOpenPos}, max_dd=${maxDdPct}%.`
      );

      if (nextRunning === 1 && nextMode !== 'backtest') {
        void tradingEngine.runTick(false);
      }

      const updated = db.prepare('SELECT * FROM bot_config WHERE id = 1').get() as BotConfigRow;
      res.json({
        config: {
          ...updated,
          is_running: updated.is_running === 1,
          live_confirmed: updated.live_confirmed === 1,
        },
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/live/confirm', (req, res) => {
    try {
      const parsed = LiveConfirmSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'All safety checkboxes must be confirmed.' });
        return;
      }

      const expectedSecret = process.env.LIVE_MODE_SECRET?.trim();
      if (expectedSecret) {
        const provided = parsed.data.secret?.trim() ?? '';
        if (!provided || !timingSafeMatch(provided, expectedSecret)) {
          logEvent('WARN', 'security', 'Failed Live mode confirmation attempt (invalid LIVE_MODE_SECRET).');
          res.status(403).json({ error: 'Invalid Live Mode passphrase.' });
          return;
        }
      }

      db.prepare('UPDATE bot_config SET live_confirmed = 1, updated_at = CURRENT_TIMESTAMP WHERE id = 1').run();
      logEvent('WARN', 'security', 'Live trading mode safety acknowledgment confirmed (live_confirmed = 1).');
      res.json({ ok: true, live_confirmed: true });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/live/revoke', (_req, res) => {
    try {
      const current = db.prepare('SELECT bot_mode FROM bot_config WHERE id = 1').get() as { bot_mode: string };
      const fallbackMode = current.bot_mode === 'live' ? 'paper' : current.bot_mode;
      db.prepare(
        'UPDATE bot_config SET live_confirmed = 0, bot_mode = ?, is_running = 0, updated_at = CURRENT_TIMESTAMP WHERE id = 1'
      ).run(fallbackMode);
      logEvent('INFO', 'security', 'Live trading confirmation revoked and bot paused.');
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/strategies', async (req, res) => {
    try {
      const parsed = CreateStrategySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid custom strategy payload.' });
        return;
      }

      const validatedParams = validateStrategyParams(parsed.data.strategy_type, parsed.data.params);
      const baseSlug = parsed.data.display_name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 32);
      const uniqueName = `${baseSlug || 'custom'}_${Date.now().toString(36)}`;

      const info = db
        .prepare(
          `INSERT INTO strategies (name, strategy_type, display_name, symbol, timeframe, is_enabled, is_custom, params_json)
           VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
        )
        .run(
          uniqueName,
          parsed.data.strategy_type,
          parsed.data.display_name,
          parsed.data.symbol,
          parsed.data.timeframe,
          parsed.data.is_enabled ? 1 : 0,
          JSON.stringify(validatedParams)
        );

      logEvent(
        'INFO',
        'strategy_config',
        `Created custom strategy "${parsed.data.display_name}" (${parsed.data.strategy_type}) on ${parsed.data.symbol} (${parsed.data.timeframe}).`
      );

      await tradingEngine.evaluateSignalsOnly();

      const created = db
        .prepare('SELECT * FROM strategies WHERE id = ?')
        .get(Number(info.lastInsertRowid)) as StrategyRow;
      res.status(201).json({
        strategy: {
          ...created,
          is_enabled: created.is_enabled === 1,
          is_custom: created.is_custom === 1,
          params: JSON.parse(created.params_json),
        },
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.delete('/api/strategies/:id', async (req, res) => {
    try {
      const strategyId = Number(req.params.id);
      if (!Number.isInteger(strategyId) || strategyId <= 0) {
        res.status(400).json({ error: 'Invalid strategy ID.' });
        return;
      }

      const existing = db.prepare('SELECT * FROM strategies WHERE id = ?').get(strategyId) as StrategyRow | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Strategy not found.' });
        return;
      }

      if (existing.is_custom !== 1) {
        res.status(400).json({ error: 'Built-in strategies cannot be deleted. Disable the strategy instead.' });
        return;
      }

      const orderCount = (
        db.prepare('SELECT COUNT(*) as count FROM orders WHERE strategy_id = ?').get(strategyId) as { count: number }
      ).count;

      const deleteTx = db.transaction(() => {
        if (orderCount > 0) {
          db.prepare("DELETE FROM orders WHERE strategy_id = ? AND mode = 'backtest'").run(strategyId);
          const nonBacktestCount = (
            db.prepare("SELECT COUNT(*) as count FROM orders WHERE strategy_id = ? AND mode != 'backtest'").get(strategyId) as {
              count: number;
            }
          ).count;
          if (nonBacktestCount > 0) {
            throw new Error(
              'Cannot delete a custom strategy with recorded paper or live orders. Disable it instead to preserve trade history.'
            );
          }
        }
        db.prepare('DELETE FROM strategies WHERE id = ?').run(strategyId);
      });
      deleteTx();

      logEvent('INFO', 'strategy_config', `Deleted custom strategy "${existing.display_name}".`);
      await tradingEngine.evaluateSignalsOnly();
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.patch('/api/strategies/:id', async (req, res) => {
    try {
      const strategyId = Number(req.params.id);
      if (!Number.isInteger(strategyId) || strategyId <= 0) {
        res.status(400).json({ error: 'Invalid strategy ID.' });
        return;
      }

      const existing = db.prepare('SELECT * FROM strategies WHERE id = ?').get(strategyId) as StrategyRow | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Strategy not found.' });
        return;
      }

      const parsed = StrategyUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid strategy update.' });
        return;
      }

      const nextName = parsed.data.display_name ?? existing.display_name;
      const nextSymbol = parsed.data.symbol ?? existing.symbol;
      const nextTimeframe = parsed.data.timeframe ?? existing.timeframe;
      const nextEnabled = parsed.data.is_enabled !== undefined ? (parsed.data.is_enabled ? 1 : 0) : existing.is_enabled;

      const stratType = existing.strategy_type || existing.name;
      const currentParams = JSON.parse(existing.params_json) as Record<string, number>;
      const mergedParams = parsed.data.params ? { ...currentParams, ...parsed.data.params } : currentParams;
      const validatedParams = validateStrategyParams(stratType, mergedParams);

      db.prepare(`
        UPDATE strategies
        SET display_name = ?, symbol = ?, timeframe = ?, is_enabled = ?, params_json = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(nextName, nextSymbol, nextTimeframe, nextEnabled, JSON.stringify(validatedParams), strategyId);

      logEvent(
        'INFO',
        'strategy_config',
        `Updated ${nextName}: ${nextSymbol} (${nextTimeframe}), enabled=${nextEnabled === 1 ? 'yes' : 'no'}.`
      );

      await tradingEngine.evaluateSignalsOnly();

      const updated = db.prepare('SELECT * FROM strategies WHERE id = ?').get(strategyId) as StrategyRow;
      res.json({
        strategy: {
          ...updated,
          is_enabled: updated.is_enabled === 1,
          is_custom: updated.is_custom === 1,
          params: JSON.parse(updated.params_json),
        },
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.get('/api/candles', async (req, res) => {
    try {
      const symbol = (typeof req.query.symbol === 'string' ? req.query.symbol : 'BTC-USD') as AllowedSymbol;
      const timeframe = (typeof req.query.timeframe === 'string' ? req.query.timeframe : '1h') as AllowedTimeframe;
      if (!ALLOWED_SYMBOLS.includes(symbol) || !ALLOWED_TIMEFRAMES.includes(timeframe)) {
        res.status(400).json({ error: 'Unsupported symbol or timeframe.' });
        return;
      }

      const feed = await getCandles(symbol, timeframe, 80);
      let indicators: unknown[] = [];

      if (typeof req.query.strategyId === 'string') {
        const sid = Number(req.query.strategyId);
        if (Number.isInteger(sid) && sid > 0) {
          const row = db.prepare('SELECT * FROM strategies WHERE id = ?').get(sid) as StrategyRow | undefined;
          if (row) {
            const impl = getStrategyImpl(row.strategy_type || row.name);
            const params = JSON.parse(row.params_json) as Record<string, number>;
            indicators = impl.computeIndicators(feed.candles, params);
          }
        }
      }

      res.json({
        symbol: feed.symbol,
        timeframe: feed.timeframe,
        source: feed.source,
        lastPrice: feed.lastPrice,
        candles: feed.candles,
        indicators,
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/engine/tick', async (_req, res) => {
    try {
      const result = await tradingEngine.runTick(true);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/paper/test-order', async (req, res) => {
    try {
      const config = db.prepare('SELECT * FROM bot_config WHERE id = 1').get() as BotConfigRow;
      if (config.bot_mode !== 'paper') {
        res.status(400).json({ error: 'Test orders can only be triggered in Paper mode.' });
        return;
      }

      const strategyId = Number(req.body?.strategy_id);
      const side = req.body?.side === 'sell' ? 'sell' : 'buy';
      const strategy = db.prepare('SELECT * FROM strategies WHERE id = ?').get(strategyId) as StrategyRow | undefined;
      if (!strategy) {
        res.status(404).json({ error: 'Strategy not found.' });
        return;
      }

      const latestPrices: Record<string, number> = {};
      for (const sym of ALLOWED_SYMBOLS) {
        const feed = await getCandles(sym, '15m', 30);
        latestPrices[sym] = feed.lastPrice;
      }
      const price = latestPrices[strategy.symbol];
      const risk = new RiskManager().evaluate({
        mode: 'paper',
        strategyId: strategy.id,
        symbol: strategy.symbol,
        side,
        price,
        latestPrices,
      });

      if (!risk.approved) {
        logEvent('WARN', 'risk_manager', `Manual paper test ${side} on ${strategy.symbol}: ${risk.reason}`);
        res.status(400).json({ error: risk.reason });
        return;
      }

      const adapter = new PaperExecutionAdapter();
      const result = await adapter.executeOrder({
        mode: 'paper',
        strategyId: strategy.id,
        symbol: strategy.symbol,
        side,
        qty: risk.qty,
        price,
        reason: `Manual paper ${side} check via ${strategy.display_name}`,
      });

      res.json({ result });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/paper/reset', (_req, res) => {
    try {
      const today = getTodayUtcDate();
      const resetTx = db.transaction(() => {
        db.prepare("UPDATE balances SET free = 10000.0, locked = 0.0, updated_at = CURRENT_TIMESTAMP WHERE mode = 'paper' AND asset = 'USD'").run();
        db.prepare("UPDATE balances SET free = 0.0, locked = 0.0, updated_at = CURRENT_TIMESTAMP WHERE mode = 'paper' AND asset != 'USD'").run();
        db.prepare(
          `INSERT INTO daily_metrics (trade_date, mode, starting_equity, realized_pnl, kill_switch_triggered)
           VALUES (?, 'paper', 10000.0, 0.0, 0)
           ON CONFLICT(trade_date, mode) DO UPDATE SET starting_equity = 10000.0, realized_pnl = 0.0, kill_switch_triggered = 0`
        ).run(today);
      });
      resetTx();
      logEvent('INFO', 'paper_adapter', 'Paper account balances reset to $10,000.00 USD and daily metrics cleared.');
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/risk/reset-kill-switch', (_req, res) => {
    try {
      const config = db.prepare('SELECT bot_mode FROM bot_config WHERE id = 1').get() as { bot_mode: string };
      const mode = config.bot_mode === 'live' ? 'live' : 'paper';
      const today = getTodayUtcDate();
      db.prepare('UPDATE daily_metrics SET kill_switch_triggered = 0 WHERE trade_date = ? AND mode = ?').run(today, mode);
      logEvent('WARN', 'risk_manager', `Daily drawdown kill switch manually reset for ${mode} mode.`);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.post('/api/backtest', async (req, res) => {
    try {
      const parsed = BacktestRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid backtest request.' });
        return;
      }
      const summary = await runBacktestSimulation({
        strategyId: parsed.data.strategy_id,
        symbol: parsed.data.symbol,
        timeframe: parsed.data.timeframe,
        candleCount: parsed.data.candle_count,
        initialCapital: parsed.data.initial_capital,
      });
      res.json({ summary });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Kestrel Trade server running on http://localhost:${PORT}`);
  });
}

void startServer();
