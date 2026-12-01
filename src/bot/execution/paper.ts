import { getDb, getTodayUtcDate } from '../core/db.ts';
import { logEvent } from '../core/logger.ts';
import { ExecutionAdapter, type ExecutionResult, type OrderRequest } from './base.ts';

const PAPER_FEE_RATE = 0.001; // 0.10% simulated exchange fee

export class PaperExecutionAdapter extends ExecutionAdapter {
  readonly mode = 'paper' as const;

  async executeOrder(req: OrderRequest): Promise<ExecutionResult> {
    const db = getDb();
    const baseAsset = req.symbol.split('-')[0];
    const notional = req.qty * req.price;
    const fee = Number((notional * PAPER_FEE_RATE).toFixed(4));
    const exchangeOrderId = `PAPER-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

    const runTx = db.transaction((): ExecutionResult => {
      const usdRow = db
        .prepare("SELECT free FROM balances WHERE mode = 'paper' AND asset = 'USD'")
        .get() as { free: number } | undefined;
      const baseRow = db
        .prepare("SELECT free FROM balances WHERE mode = 'paper' AND asset = ?")
        .get(baseAsset) as { free: number } | undefined;

      const usdFree = usdRow?.free ?? 0;
      const baseFree = baseRow?.free ?? 0;

      if (req.side === 'buy') {
        const totalCost = notional + fee;
        if (usdFree < totalCost) {
          const info = db
            .prepare(
              `INSERT INTO orders (mode, strategy_id, exchange_order_id, symbol, side, qty, price, fee, status, pnl, reason)
               VALUES ('paper', ?, ?, ?, 'buy', ?, ?, 0, 'rejected', NULL, ?)`
            )
            .run(req.strategyId, exchangeOrderId, req.symbol, req.qty, req.price, 'Insufficient paper USD balance.');

          return {
            orderId: Number(info.lastInsertRowid),
            exchangeOrderId,
            status: 'rejected',
            filledQty: 0,
            filledPrice: req.price,
            fee: 0,
            pnl: null,
            message: 'Insufficient paper USD balance.',
          };
        }

        db.prepare(
          "UPDATE balances SET free = free - ?, updated_at = CURRENT_TIMESTAMP WHERE mode = 'paper' AND asset = 'USD'"
        ).run(totalCost);
        db.prepare(
          `INSERT INTO balances (mode, asset, free, locked) VALUES ('paper', ?, ?, 0.0)
           ON CONFLICT(mode, asset) DO UPDATE SET free = free + excluded.free, updated_at = CURRENT_TIMESTAMP`
        ).run(baseAsset, req.qty);

        const info = db
          .prepare(
            `INSERT INTO orders (mode, strategy_id, exchange_order_id, symbol, side, qty, price, fee, status, pnl, reason)
             VALUES ('paper', ?, ?, ?, 'buy', ?, ?, ?, 'filled', NULL, ?)`
          )
          .run(req.strategyId, exchangeOrderId, req.symbol, req.qty, req.price, fee, req.reason);

        return {
          orderId: Number(info.lastInsertRowid),
          exchangeOrderId,
          status: 'filled',
          filledQty: req.qty,
          filledPrice: req.price,
          fee,
          pnl: null,
          message: `Paper buy filled: ${req.qty} ${baseAsset} @ $${req.price.toFixed(2)}.`,
        };
      }

      // Sell side
      const sellQty = Math.min(req.qty, baseFree);
      if (sellQty <= 0) {
        return {
          orderId: null,
          exchangeOrderId: null,
          status: 'rejected',
          filledQty: 0,
          filledPrice: req.price,
          fee: 0,
          pnl: null,
          message: `No ${baseAsset} balance available to sell.`,
        };
      }

      const lastBuy = db
        .prepare(
          `SELECT price, fee, qty FROM orders
           WHERE mode = 'paper' AND symbol = ? AND side = 'buy' AND status = 'filled'
           ORDER BY id DESC LIMIT 1`
        )
        .get(req.symbol) as { price: number; fee: number; qty: number } | undefined;

      const avgEntryPrice = lastBuy?.price ?? req.price;
      const proceeds = sellQty * req.price - fee;
      const costBasis = sellQty * avgEntryPrice;
      const realizedPnl = Number((proceeds - costBasis).toFixed(2));

      db.prepare(
        "UPDATE balances SET free = MAX(0, free - ?), updated_at = CURRENT_TIMESTAMP WHERE mode = 'paper' AND asset = ?"
      ).run(sellQty, baseAsset);
      db.prepare(
        "UPDATE balances SET free = free + ?, updated_at = CURRENT_TIMESTAMP WHERE mode = 'paper' AND asset = 'USD'"
      ).run(proceeds);

      const today = getTodayUtcDate();
      db.prepare(
        `UPDATE daily_metrics SET realized_pnl = realized_pnl + ? WHERE trade_date = ? AND mode = 'paper'`
      ).run(realizedPnl, today);

      const info = db
        .prepare(
          `INSERT INTO orders (mode, strategy_id, exchange_order_id, symbol, side, qty, price, fee, status, pnl, reason)
           VALUES ('paper', ?, ?, ?, 'sell', ?, ?, ?, 'filled', ?, ?)`
        )
        .run(req.strategyId, exchangeOrderId, req.symbol, sellQty, req.price, fee, realizedPnl, req.reason);

      return {
        orderId: Number(info.lastInsertRowid),
        exchangeOrderId,
        status: 'filled',
        filledQty: sellQty,
        filledPrice: req.price,
        fee,
        pnl: realizedPnl,
        message: `Paper sell filled: ${sellQty} ${baseAsset} @ $${req.price.toFixed(2)} (PnL ${
          realizedPnl >= 0 ? '+' : ''
        }$${realizedPnl.toFixed(2)}).`,
      };
    });

    const result = runTx();
    logEvent(result.status === 'filled' ? 'INFO' : 'WARN', 'paper_adapter', result.message);
    return result;
  }
}
