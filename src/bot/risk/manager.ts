import { getDb, getTodayUtcDate } from '../core/db.ts';
import { logEvent } from '../core/logger.ts';
import type { BotConfigRow, DailyMetricRow, OrderSide } from '../core/models.ts';

export interface RiskCheckInput {
  mode: 'paper' | 'live';
  strategyId: number;
  symbol: string;
  side: OrderSide;
  price: number;
  latestPrices: Record<string, number>;
}

export interface RiskCheckResult {
  approved: boolean;
  qty: number;
  reason: string;
}

export class RiskManager {
  evaluate(input: RiskCheckInput): RiskCheckResult {
    const db = getDb();
    const config = db.prepare('SELECT * FROM bot_config WHERE id = 1').get() as BotConfigRow;
    const baseAsset = input.symbol.split('-')[0];

    const balances = db
      .prepare('SELECT asset, free, locked FROM balances WHERE mode = ?')
      .all(input.mode) as { asset: string; free: number; locked: number }[];

    let usdFree = 0;
    let baseFree = 0;
    let totalEquity = 0;
    let openPositionsCount = 0;

    for (const row of balances) {
      const totalAmt = row.free + row.locked;
      if (row.asset === 'USD') {
        usdFree = row.free;
        totalEquity += totalAmt;
      } else {
        const assetPrice = input.latestPrices[`${row.asset}-USD`] ?? (row.asset === baseAsset ? input.price : 0);
        const valueUsd = totalAmt * assetPrice;
        totalEquity += valueUsd;
        if (valueUsd >= 5.0) {
          openPositionsCount += 1;
        }
        if (row.asset === baseAsset) {
          baseFree = row.free;
        }
      }
    }

    const today = getTodayUtcDate();
    let daily = db
      .prepare('SELECT * FROM daily_metrics WHERE trade_date = ? AND mode = ?')
      .get(today, input.mode) as DailyMetricRow | undefined;

    if (!daily) {
      const initEquity = Math.max(totalEquity, 1);
      db.prepare(
        'INSERT INTO daily_metrics (trade_date, mode, starting_equity, realized_pnl, kill_switch_triggered) VALUES (?, ?, ?, 0.0, 0)'
      ).run(today, input.mode, initEquity);
      daily = {
        trade_date: today,
        mode: input.mode,
        starting_equity: initEquity,
        realized_pnl: 0,
        kill_switch_triggered: 0,
      };
    }

    // Check daily drawdown kill switch
    const maxLossUsd = -(daily.starting_equity * (config.max_daily_drawdown_pct / 100));
    if (daily.kill_switch_triggered === 1 || (daily.starting_equity > 0 && daily.realized_pnl <= maxLossUsd)) {
      if (daily.kill_switch_triggered === 0) {
        db.prepare('UPDATE daily_metrics SET kill_switch_triggered = 1 WHERE trade_date = ? AND mode = ?').run(
          today,
          input.mode
        );
        db.prepare("UPDATE bot_config SET is_running = 0, updated_at = CURRENT_TIMESTAMP WHERE id = 1").run();
        logEvent(
          'ERROR',
          'risk_manager',
          `Daily drawdown kill switch triggered in ${input.mode} mode (realized PnL $${daily.realized_pnl.toFixed(
            2
          )} exceeded -${config.max_daily_drawdown_pct}% limit). Bot paused.`
        );
      }

      if (input.side === 'buy') {
        return {
          approved: false,
          qty: 0,
          reason: `Rejected by daily drawdown kill switch (limit -${config.max_daily_drawdown_pct}% reached).`,
        };
      }
    }

    if (input.side === 'sell') {
      if (baseFree * input.price < 1.0) {
        return {
          approved: false,
          qty: 0,
          reason: `No ${baseAsset} position held to sell.`,
        };
      }
      return {
        approved: true,
        qty: Number(baseFree.toFixed(6)),
        reason: `Risk check passed: closing full ${baseFree.toFixed(6)} ${baseAsset} position.`,
      };
    }

    // Buy side checks
    const alreadyHoldingBase = baseFree * input.price >= 5.0;
    if (!alreadyHoldingBase && openPositionsCount >= config.max_open_positions) {
      return {
        approved: false,
        qty: 0,
        reason: `Rejected: maximum open positions limit (${config.max_open_positions}) reached.`,
      };
    }

    const maxOrderUsd = totalEquity * (config.max_position_pct / 100);
    const spendableUsd = Math.min(maxOrderUsd, usdFree * 0.998);

    if (spendableUsd < 10.0) {
      return {
        approved: false,
        qty: 0,
        reason: `Rejected: available allocation ($${spendableUsd.toFixed(2)}) is below $10.00 minimum order size.`,
      };
    }

    const qty = Number((spendableUsd / input.price).toFixed(6));
    if (qty <= 0) {
      return {
        approved: false,
        qty: 0,
        reason: 'Calculated order quantity was zero.',
      };
    }

    return {
      approved: true,
      qty,
      reason: `Risk check passed: $${spendableUsd.toFixed(2)} (${config.max_position_pct}% max position cap).`,
    };
  }
}
