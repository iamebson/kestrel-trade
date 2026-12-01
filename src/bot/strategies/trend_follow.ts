import type { Candle } from '../data/market_feed.ts';
import { BaseStrategy, sma, type IndicatorPoint, type Signal, type StrategyParamField } from './base.ts';

export class TrendFollowStrategy extends BaseStrategy {
  readonly name = 'trend_follow';
  readonly displayName = 'Trend Following (Moving Average Crossover)';
  readonly summary =
    'Buys when a shorter price average crosses above a longer average, and exits on a downward cross or protective stop/target.';

  readonly paramFields: StrategyParamField[] = [
    {
      key: 'fast_period',
      label: 'Fast Average Window',
      helper: 'Number of recent candles used for the quick price average.',
      min: 2,
      max: 50,
      step: 1,
      unit: 'candles',
    },
    {
      key: 'slow_period',
      label: 'Slow Average Window',
      helper: 'Longer baseline average; must stay larger than the fast window.',
      min: 5,
      max: 200,
      step: 1,
      unit: 'candles',
    },
    {
      key: 'stop_loss_pct',
      label: 'Protective Stop Loss',
      helper: 'Automatically exit an open position if price drops by this percentage.',
      min: 0.5,
      max: 25,
      step: 0.5,
      unit: '%',
    },
    {
      key: 'take_profit_pct',
      label: 'Profit Target',
      helper: 'Lock in gains automatically if price rises by this percentage.',
      min: 0.5,
      max: 100,
      step: 0.5,
      unit: '%',
    },
  ];

  analyze(
    candles: Candle[],
    params: Record<string, number>,
    hasOpenPosition = false,
    entryPrice: number | null = null
  ): Signal {
    const fastPeriod = Math.round(params.fast_period ?? 9);
    const slowPeriod = Math.round(params.slow_period ?? 21);
    const stopLossPct = params.stop_loss_pct ?? 2.5;
    const takeProfitPct = params.take_profit_pct ?? 5.0;

    if (candles.length < slowPeriod + 2) {
      return {
        action: 'hold',
        reason: `Waiting for at least ${slowPeriod + 2} candles to compute trend averages.`,
        metadata: { candles_available: candles.length },
      };
    }

    const closes = candles.map((c) => c.close);
    const fastArr = sma(closes, fastPeriod);
    const slowArr = sma(closes, slowPeriod);

    const lastIdx = closes.length - 1;
    const prevIdx = lastIdx - 1;
    const currPrice = closes[lastIdx];
    const currFast = fastArr[lastIdx]!;
    const currSlow = slowArr[lastIdx]!;
    const prevFast = fastArr[prevIdx]!;
    const prevSlow = slowArr[prevIdx]!;
    const spreadPct = Number((((currFast - currSlow) / currSlow) * 100).toFixed(2));

    if (hasOpenPosition && entryPrice && entryPrice > 0) {
      const changePct = ((currPrice - entryPrice) / entryPrice) * 100;
      if (changePct <= -stopLossPct) {
        return {
          action: 'sell',
          reason: `Stop loss triggered at ${changePct.toFixed(2)}% below entry ($${entryPrice.toFixed(2)}).`,
          metadata: { fast: Number(currFast.toFixed(2)), slow: Number(currSlow.toFixed(2)), change_pct: Number(changePct.toFixed(2)) },
        };
      }
      if (changePct >= takeProfitPct) {
        return {
          action: 'sell',
          reason: `Profit target reached (+${changePct.toFixed(2)}% above entry $${entryPrice.toFixed(2)}).`,
          metadata: { fast: Number(currFast.toFixed(2)), slow: Number(currSlow.toFixed(2)), change_pct: Number(changePct.toFixed(2)) },
        };
      }
    }

    if (prevFast <= prevSlow && currFast > currSlow) {
      return {
        action: 'buy',
        reason: `Fast ${fastPeriod}-candle average crossed above slow ${slowPeriod}-candle average (${spreadPct >= 0 ? '+' : ''}${spreadPct}%).`,
        metadata: { fast: Number(currFast.toFixed(2)), slow: Number(currSlow.toFixed(2)), spread_pct: spreadPct },
      };
    }

    if (prevFast >= prevSlow && currFast < currSlow) {
      return {
        action: 'sell',
        reason: `Fast ${fastPeriod}-candle average crossed below slow ${slowPeriod}-candle average (${spreadPct}%).`,
        metadata: { fast: Number(currFast.toFixed(2)), slow: Number(currSlow.toFixed(2)), spread_pct: spreadPct },
      };
    }

    return {
      action: 'hold',
      reason:
        currFast > currSlow
          ? `Uptrend intact: fast average leads slow average by +${spreadPct}%.`
          : `Downtrend intact: fast average trails slow average by ${spreadPct}%.`,
      metadata: { fast: Number(currFast.toFixed(2)), slow: Number(currSlow.toFixed(2)), spread_pct: spreadPct },
    };
  }

  computeIndicators(candles: Candle[], params: Record<string, number>): IndicatorPoint[] {
    const fastPeriod = Math.round(params.fast_period ?? 9);
    const slowPeriod = Math.round(params.slow_period ?? 21);
    const closes = candles.map((c) => c.close);
    const fastArr = sma(closes, fastPeriod);
    const slowArr = sma(closes, slowPeriod);

    return candles.map((c, idx) => ({
      timestamp: c.timestamp,
      primary: fastArr[idx],
      secondary: slowArr[idx],
    }));
  }
}
