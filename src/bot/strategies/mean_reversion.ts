import type { Candle } from '../data/market_feed.ts';
import { BaseStrategy, computeRsi, sma, stdDev, type IndicatorPoint, type Signal, type StrategyParamField } from './base.ts';

export class MeanReversionStrategy extends BaseStrategy {
  readonly name = 'mean_reversion';
  readonly displayName = 'Mean Reversion (Bollinger + RSI)';
  readonly summary =
    'Buys temporary dips below the lower price band when momentum looks oversold, and sells rebounds near the upper band.';

  readonly paramFields: StrategyParamField[] = [
    {
      key: 'lookback_period',
      label: 'Band Lookback Window',
      helper: 'Candles used to measure the average price and normal volatility band.',
      min: 5,
      max: 100,
      step: 1,
      unit: 'candles',
    },
    {
      key: 'std_dev',
      label: 'Band Width Multiplier',
      helper: 'How wide the upper and lower bands sit around the average price.',
      min: 0.5,
      max: 4.0,
      step: 0.1,
      unit: 'σ',
    },
    {
      key: 'rsi_period',
      label: 'Momentum (RSI) Window',
      helper: 'Candles used to gauge whether recent buying or selling is stretched.',
      min: 5,
      max: 30,
      step: 1,
      unit: 'candles',
    },
    {
      key: 'rsi_oversold',
      label: 'Oversold Buy Threshold',
      helper: 'RSI level below which selling pressure is considered stretched.',
      min: 10,
      max: 45,
      step: 1,
      unit: 'RSI',
    },
    {
      key: 'rsi_overbought',
      label: 'Overbought Sell Threshold',
      helper: 'RSI level above which buying pressure is considered stretched.',
      min: 55,
      max: 90,
      step: 1,
      unit: 'RSI',
    },
  ];

  analyze(candles: Candle[], params: Record<string, number>): Signal {
    const lookback = Math.round(params.lookback_period ?? 20);
    const mult = params.std_dev ?? 2.0;
    const rsiPeriod = Math.round(params.rsi_period ?? 14);
    const oversold = params.rsi_oversold ?? 32;
    const overbought = params.rsi_overbought ?? 68;

    const minNeeded = Math.max(lookback, rsiPeriod + 1) + 1;
    if (candles.length < minNeeded) {
      return {
        action: 'hold',
        reason: `Waiting for at least ${minNeeded} candles to calculate volatility bands and RSI.`,
        metadata: { candles_available: candles.length },
      };
    }

    const closes = candles.map((c) => c.close);
    const means = sma(closes, lookback);
    const sigmas = stdDev(closes, lookback, means);
    const rsis = computeRsi(closes, rsiPeriod);

    const lastIdx = closes.length - 1;
    const price = closes[lastIdx];
    const mean = means[lastIdx]!;
    const sigma = sigmas[lastIdx]!;
    const rsi = rsis[lastIdx]!;
    const upper = mean + mult * sigma;
    const lower = mean - mult * sigma;

    if (price <= lower && rsi <= oversold) {
      return {
        action: 'buy',
        reason: `Price ($${price.toFixed(2)}) dipped to lower band ($${lower.toFixed(2)}) with oversold RSI (${rsi.toFixed(1)}).`,
        metadata: {
          price: Number(price.toFixed(2)),
          lower_band: Number(lower.toFixed(2)),
          upper_band: Number(upper.toFixed(2)),
          rsi: Number(rsi.toFixed(1)),
        },
      };
    }

    if (price >= upper || rsi >= overbought) {
      return {
        action: 'sell',
        reason:
          price >= upper
            ? `Price ($${price.toFixed(2)}) reached upper band ($${upper.toFixed(2)}), taking mean-reversion exit.`
            : `Momentum reached overbought RSI (${rsi.toFixed(1)} ≥ ${overbought}).`,
        metadata: {
          price: Number(price.toFixed(2)),
          lower_band: Number(lower.toFixed(2)),
          upper_band: Number(upper.toFixed(2)),
          rsi: Number(rsi.toFixed(1)),
        },
      };
    }

    return {
      action: 'hold',
      reason: `Price ($${price.toFixed(2)}) sits inside normal bands ($${lower.toFixed(2)} – $${upper.toFixed(2)}) with neutral RSI (${rsi.toFixed(1)}).`,
      metadata: {
        price: Number(price.toFixed(2)),
        lower_band: Number(lower.toFixed(2)),
        upper_band: Number(upper.toFixed(2)),
        rsi: Number(rsi.toFixed(1)),
      },
    };
  }

  computeIndicators(candles: Candle[], params: Record<string, number>): IndicatorPoint[] {
    const lookback = Math.round(params.lookback_period ?? 20);
    const mult = params.std_dev ?? 2.0;
    const rsiPeriod = Math.round(params.rsi_period ?? 14);
    const closes = candles.map((c) => c.close);
    const means = sma(closes, lookback);
    const sigmas = stdDev(closes, lookback, means);
    const rsis = computeRsi(closes, rsiPeriod);

    return candles.map((c, idx) => {
      const m = means[idx];
      const s = sigmas[idx];
      return {
        timestamp: c.timestamp,
        primary: m,
        upper: m !== undefined && s !== undefined ? m + mult * s : undefined,
        lower: m !== undefined && s !== undefined ? m - mult * s : undefined,
        rsi: rsis[idx],
      };
    });
  }
}
