import { getDb } from '../core/db.ts';
import { logEvent } from '../core/logger.ts';
import type { AllowedSymbol, AllowedTimeframe, BotConfigRow, StrategyRow } from '../core/models.ts';
import { getCandles, type Candle } from '../data/market_feed.ts';
import type { IndicatorPoint } from '../strategies/base.ts';
import { getStrategyImpl } from '../strategies/registry.ts';
import { ExecutionAdapter, type ExecutionResult, type OrderRequest } from './base.ts';

export class BacktestExecutionAdapter extends ExecutionAdapter {
  readonly mode = 'backtest' as const;

  async executeOrder(req: OrderRequest): Promise<ExecutionResult> {
    const db = getDb();
    const info = db
      .prepare(
        `INSERT INTO orders (mode, strategy_id, exchange_order_id, symbol, side, qty, price, fee, status, pnl, reason)
         VALUES ('backtest', ?, ?, ?, ?, ?, ?, ?, 'filled', NULL, ?)`
      )
      .run(
        req.strategyId,
        `BT-${Date.now()}`,
        req.symbol,
        req.side,
        req.qty,
        req.price,
        Number((req.qty * req.price * 0.001).toFixed(4)),
        req.reason
      );

    return {
      orderId: Number(info.lastInsertRowid),
      exchangeOrderId: `BT-${info.lastInsertRowid}`,
      status: 'filled',
      filledQty: req.qty,
      filledPrice: req.price,
      fee: Number((req.qty * req.price * 0.001).toFixed(4)),
      pnl: null,
      message: `Backtest simulated ${req.side} recorded.`,
    };
  }
}

export interface BacktestTrade {
  timestamp: number;
  side: 'buy' | 'sell';
  price: number;
  qty: number;
  fee: number;
  pnl: number | null;
  reason: string;
}

export interface BacktestEquityPoint {
  timestamp: number;
  equity: number;
  price: number;
}

export interface BacktestSummary {
  strategyId: number;
  strategyName: string;
  symbol: AllowedSymbol;
  timeframe: AllowedTimeframe;
  source: 'coinbase' | 'synthetic_feed';
  initialCapital: number;
  finalEquity: number;
  totalReturnPct: number;
  maxDrawdownPct: number;
  winRatePct: number;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  candles: Candle[];
  indicators: IndicatorPoint[];
  equityCurve: BacktestEquityPoint[];
  trades: BacktestTrade[];
}

export async function runBacktestSimulation(params: {
  strategyId: number;
  symbol: AllowedSymbol;
  timeframe: AllowedTimeframe;
  candleCount: number;
  initialCapital: number;
}): Promise<BacktestSummary> {
  const db = getDb();
  const strategyRow = db
    .prepare('SELECT * FROM strategies WHERE id = ?')
    .get(params.strategyId) as StrategyRow | undefined;

  if (!strategyRow) {
    throw new Error('Selected strategy was not found.');
  }

  const config = db.prepare('SELECT * FROM bot_config WHERE id = 1').get() as BotConfigRow;
  const strategyImpl = getStrategyImpl(strategyRow.strategy_type || strategyRow.name);
  const parsedParams = JSON.parse(strategyRow.params_json) as Record<string, number>;

  const feed = await getCandles(params.symbol, params.timeframe, params.candleCount);
  const candles = feed.candles;
  const indicators = strategyImpl.computeIndicators(candles, parsedParams);

  let cash = params.initialCapital;
  let assetQty = 0;
  let entryPrice: number | null = null;
  let peakEquity = params.initialCapital;
  let maxDrawdownPct = 0;
  let killTriggered = false;
  const feeRate = 0.001;

  const trades: BacktestTrade[] = [];
  const equityCurve: BacktestEquityPoint[] = [];

  for (let i = 0; i < candles.length; i++) {
    const window = candles.slice(0, i + 1);
    const candle = candles[i];
    const currentEquity = cash + assetQty * candle.close;

    if (currentEquity > peakEquity) {
      peakEquity = currentEquity;
    }
    const ddPct = peakEquity > 0 ? ((peakEquity - currentEquity) / peakEquity) * 100 : 0;
    if (ddPct > maxDrawdownPct) {
      maxDrawdownPct = ddPct;
    }

    if (ddPct >= config.max_daily_drawdown_pct && !killTriggered) {
      killTriggered = true;
    }

    if (i >= 25) {
      const signal = strategyImpl.analyze(window, parsedParams, assetQty > 0, entryPrice);

      if (signal.action === 'buy' && assetQty === 0 && !killTriggered) {
        const allocationUsd = Math.min(currentEquity * (config.max_position_pct / 100), cash * 0.998);
        if (allocationUsd >= 10) {
          const fee = Number((allocationUsd * feeRate).toFixed(4));
          const netUsd = allocationUsd - fee;
          const qty = Number((netUsd / candle.close).toFixed(6));
          cash -= allocationUsd;
          assetQty = qty;
          entryPrice = candle.close;
          trades.push({
            timestamp: candle.timestamp,
            side: 'buy',
            price: candle.close,
            qty,
            fee,
            pnl: null,
            reason: signal.reason,
          });
        }
      } else if (signal.action === 'sell' && assetQty > 0) {
        const gross = assetQty * candle.close;
        const fee = Number((gross * feeRate).toFixed(4));
        const net = gross - fee;
        const costBasis = entryPrice !== null ? assetQty * entryPrice : gross;
        const pnl = Number((net - costBasis).toFixed(2));
        cash += net;
        trades.push({
          timestamp: candle.timestamp,
          side: 'sell',
          price: candle.close,
          qty: assetQty,
          fee,
          pnl,
          reason: signal.reason,
        });
        assetQty = 0;
        entryPrice = null;
      }
    }

    equityCurve.push({
      timestamp: candle.timestamp,
      equity: Number((cash + assetQty * candle.close).toFixed(2)),
      price: candle.close,
    });
  }

  // Persist latest backtest simulated trades in orders table for unified inspection
  const persistBacktest = db.transaction(() => {
    db.prepare("DELETE FROM orders WHERE mode = 'backtest'").run();
    const insertOrder = db.prepare(`
      INSERT INTO orders (mode, strategy_id, exchange_order_id, symbol, side, qty, price, fee, status, pnl, reason, created_at)
      VALUES ('backtest', ?, ?, ?, ?, ?, ?, ?, 'filled', ?, ?, ?)
    `);
    trades.forEach((t, idx) => {
      insertOrder.run(
        strategyRow.id,
        `BT-${idx + 1}`,
        params.symbol,
        t.side,
        t.qty,
        t.price,
        t.fee,
        t.pnl,
        t.reason,
        new Date(t.timestamp).toISOString().replace('T', ' ').slice(0, 19)
      );
    });
  });
  persistBacktest();

  const finalEquity = Number((cash + assetQty * candles[candles.length - 1].close).toFixed(2));
  const totalReturnPct = Number((((finalEquity - params.initialCapital) / params.initialCapital) * 100).toFixed(2));
  const closedTrades = trades.filter((t) => t.side === 'sell' && t.pnl !== null);
  const winningTrades = closedTrades.filter((t) => (t.pnl ?? 0) > 0).length;
  const losingTrades = closedTrades.filter((t) => (t.pnl ?? 0) <= 0).length;
  const winRatePct = closedTrades.length > 0 ? Number(((winningTrades / closedTrades.length) * 100).toFixed(1)) : 0;

  logEvent(
    'INFO',
    'backtest_engine',
    `Backtest completed for ${strategyRow.display_name} on ${params.symbol} (${params.timeframe}): ${totalReturnPct >= 0 ? '+' : ''}${totalReturnPct}% return across ${trades.length} orders.`
  );

  return {
    strategyId: strategyRow.id,
    strategyName: strategyRow.display_name,
    symbol: params.symbol,
    timeframe: params.timeframe,
    source: feed.source,
    initialCapital: params.initialCapital,
    finalEquity,
    totalReturnPct,
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
    winRatePct,
    totalTrades: trades.length,
    winningTrades,
    losingTrades,
    candles,
    indicators,
    equityCurve,
    trades,
  };
}
