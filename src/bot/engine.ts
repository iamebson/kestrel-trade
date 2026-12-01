import { getDb } from './core/db.ts';
import { logEvent } from './core/logger.ts';
import type { AllowedSymbol, AllowedTimeframe, BotConfigRow, StrategyRow } from './core/models.ts';
import { getCandles } from './data/market_feed.ts';
import { LiveExecutionAdapter } from './execution/live.ts';
import { PaperExecutionAdapter } from './execution/paper.ts';
import { RiskManager } from './risk/manager.ts';
import type { Signal } from './strategies/base.ts';
import { getStrategyImpl } from './strategies/registry.ts';

export interface StrategySignalSnapshot {
  strategyId: number;
  name: string;
  displayName: string;
  symbol: string;
  timeframe: string;
  signal: Signal;
  lastPrice: number;
  source: 'coinbase' | 'synthetic_feed';
  evaluatedAt: string;
}

class TradingEngine {
  private timer: ReturnType<typeof setInterval> | null = null;
  private isTicking = false;
  private lastSignals = new Map<number, StrategySignalSnapshot>();
  private riskManager = new RiskManager();
  private paperAdapter = new PaperExecutionAdapter();
  private liveAdapter = new LiveExecutionAdapter();

  startLoop(): void {
    if (this.timer) return;
    // Run an initial signal evaluation so dashboard has fresh market prices immediately
    void this.evaluateSignalsOnly();
    this.timer = setInterval(() => {
      void this.tickIfRunning();
    }, 15_000);
  }

  stopLoop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  getLastSignals(): StrategySignalSnapshot[] {
    return Array.from(this.lastSignals.values());
  }

  async evaluateSignalsOnly(): Promise<StrategySignalSnapshot[]> {
    const db = getDb();
    const strategies = db.prepare('SELECT * FROM strategies ORDER BY id ASC').all() as StrategyRow[];
    const snapshots: StrategySignalSnapshot[] = [];

    for (const row of strategies) {
      try {
        const feed = await getCandles(row.symbol as AllowedSymbol, row.timeframe as AllowedTimeframe, 90);
        const impl = getStrategyImpl(row.strategy_type || row.name);
        const params = JSON.parse(row.params_json) as Record<string, number>;
        const signal = impl.analyze(feed.candles, params, false, null);
        const snap: StrategySignalSnapshot = {
          strategyId: row.id,
          name: row.name,
          displayName: row.display_name,
          symbol: row.symbol,
          timeframe: row.timeframe,
          signal,
          lastPrice: feed.lastPrice,
          source: feed.source,
          evaluatedAt: new Date().toISOString(),
        };
        this.lastSignals.set(row.id, snap);
        snapshots.push(snap);
      } catch (err) {
        logEvent('WARN', 'engine', `Signal preview failed for ${row.name}: ${(err as Error).message}`);
      }
    }

    return snapshots;
  }

  async tickIfRunning(): Promise<void> {
    const db = getDb();
    const config = db.prepare('SELECT * FROM bot_config WHERE id = 1').get() as BotConfigRow;
    if (config.is_running !== 1 || config.bot_mode === 'backtest') {
      return;
    }
    await this.runTick(false);
  }

  async runTick(force = false): Promise<{
    executed: number;
    snapshots: StrategySignalSnapshot[];
    messages: string[];
  }> {
    if (this.isTicking) {
      return { executed: 0, snapshots: this.getLastSignals(), messages: ['Cycle already in progress.'] };
    }

    this.isTicking = true;
    const messages: string[] = [];
    let executed = 0;

    try {
      const db = getDb();
      const config = db.prepare('SELECT * FROM bot_config WHERE id = 1').get() as BotConfigRow;

      if (config.bot_mode === 'backtest') {
        const snapshots = await this.evaluateSignalsOnly();
        return {
          executed: 0,
          snapshots,
          messages: ['Bot is currently in Backtest mode. Switch to Paper or Live mode to run live cycles.'],
        };
      }

      if (!force && config.is_running !== 1) {
        return { executed: 0, snapshots: this.getLastSignals(), messages: [] };
      }

      const activeMode = config.bot_mode; // 'paper' | 'live'
      const strategies = db.prepare('SELECT * FROM strategies ORDER BY id ASC').all() as StrategyRow[];
      const latestPrices: Record<string, number> = {};
      const feedsByStrategy = new Map<number, Awaited<ReturnType<typeof getCandles>>>();

      for (const row of strategies) {
        const feed = await getCandles(row.symbol as AllowedSymbol, row.timeframe as AllowedTimeframe, 90);
        latestPrices[row.symbol] = feed.lastPrice;
        feedsByStrategy.set(row.id, feed);
      }

      const snapshots: StrategySignalSnapshot[] = [];

      for (const row of strategies) {
        const feed = feedsByStrategy.get(row.id)!;
        const impl = getStrategyImpl(row.strategy_type || row.name);
        const params = JSON.parse(row.params_json) as Record<string, number>;
        const baseAsset = row.symbol.split('-')[0];

        const balRow = db
          .prepare('SELECT free FROM balances WHERE mode = ? AND asset = ?')
          .get(activeMode, baseAsset) as { free: number } | undefined;
        const hasOpenPosition = (balRow?.free ?? 0) * feed.lastPrice >= 5.0;

        const lastBuy = db
          .prepare(
            `SELECT price FROM orders
             WHERE mode = ? AND symbol = ? AND side = 'buy' AND status = 'filled'
             ORDER BY id DESC LIMIT 1`
          )
          .get(activeMode, row.symbol) as { price: number } | undefined;

        const signal = impl.analyze(feed.candles, params, hasOpenPosition, lastBuy?.price ?? null);

        const snap: StrategySignalSnapshot = {
          strategyId: row.id,
          name: row.name,
          displayName: row.display_name,
          symbol: row.symbol,
          timeframe: row.timeframe,
          signal,
          lastPrice: feed.lastPrice,
          source: feed.source,
          evaluatedAt: new Date().toISOString(),
        };
        this.lastSignals.set(row.id, snap);
        snapshots.push(snap);

        if (row.is_enabled !== 1 || signal.action === 'hold') {
          continue;
        }

        const risk = this.riskManager.evaluate({
          mode: activeMode,
          strategyId: row.id,
          symbol: row.symbol,
          side: signal.action,
          price: feed.lastPrice,
          latestPrices,
        });

        if (!risk.approved) {
          messages.push(`${row.symbol}: ${risk.reason}`);
          logEvent('WARN', 'risk_manager', `${row.display_name} (${row.symbol}): ${risk.reason}`);
          continue;
        }

        const adapter = activeMode === 'live' ? this.liveAdapter : this.paperAdapter;
        const execResult = await adapter.executeOrder({
          mode: activeMode,
          strategyId: row.id,
          symbol: row.symbol,
          side: signal.action,
          qty: risk.qty,
          price: feed.lastPrice,
          reason: signal.reason,
        });

        if (execResult.status === 'filled' || execResult.status === 'open') {
          executed += 1;
        }
        messages.push(execResult.message);
      }

      if (messages.length === 0) {
        messages.push('Cycle evaluated all enabled strategies: holding current positions.');
      }

      return { executed, snapshots, messages };
    } finally {
      this.isTicking = false;
    }
  }
}

export const tradingEngine = new TradingEngine();
