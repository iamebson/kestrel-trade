import type { Candle } from '../data/market_feed.ts';
import {
  BaseStrategy,
  computeRsi,
  sma,
  stdDev,
  type IndicatorPoint,
  type Signal,
  type StrategyParamField,
} from './base.ts';

/**
 * Rule encoding stored as numbers in params_json so all strategy params remain
 * strictly numeric and easily validated:
 * buy_rule:  1 = Fast MA crosses above Slow MA
 *            2 = Price crosses above Moving Average
 *            3 = RSI drops below Buy Threshold
 *            4 = Price touches Lower Bollinger Band
 * sell_rule: 1 = Fast MA crosses below Slow MA
 *            2 = Price crosses below Moving Average
 *            3 = RSI rises above Sell Threshold
 *            4 = Price touches Upper Bollinger Band
 */
export const BUY_RULE_LABELS: Record<number, string> = {
  1: 'Fast MA crosses above Slow MA',
  2: 'Price crosses above Moving Average',
  3: 'RSI drops below Buy Threshold',
  4: 'Price touches Lower Bollinger Band',
};

export const SELL_RULE_LABELS: Record<number, string> = {
  1: 'Fast MA crosses below Slow MA',
  2: 'Price crosses below Moving Average',
  3: 'RSI rises above Sell Threshold',
  4: 'Price touches Upper Bollinger Band',
};

export class CustomRuleStrategy extends BaseStrategy {
  readonly name = 'custom_rule';
  readonly displayName = 'Custom Rule Strategy';
  readonly summary =
    'Combines user-selected entry and exit rules using moving averages, RSI momentum, volatility bands, and stop/target protection.';

  readonly paramFields: StrategyParamField[] = [
    {
      key: 'fast_period',
      label: 'Fast Average Window',
      helper: 'Short-term moving average window (used by MA rules).',
      min: 2,
      max: 50,
      step: 1,
      unit: 'candles',
    },
    {
      key: 'slow_period',
      label: 'Slow / Baseline Average Window',
      helper: 'Baseline moving average or Bollinger window.',
      min: 5,
      max: 200,
      step: 1,
      unit: 'candles',
    },
    {
      key: 'std_dev',
      label: 'Band Width Multiplier',
      helper: 'Volatility multiplier for Bollinger Band rules.',
      min: 0.5,
      max: 4.0,
      step: 0.1,
      unit: 'σ',
    },
    {
      key: 'rsi_period',
      label: 'RSI Window',
      helper: 'Candles used for RSI momentum calculation.',
      min: 5,
      max: 30,
      step: 1,
      unit: 'candles',
    },
    {
      key: 'rsi_oversold',
      label: 'RSI Buy Threshold',
      helper: 'Trigger buy when RSI drops at or below this value.',
      min: 10,
      max: 48,
      step: 1,
      unit: 'RSI',
    },
    {
      key: 'rsi_overbought',
      label: 'RSI Sell Threshold',
      helper: 'Trigger sell when RSI rises at or above this value.',
      min: 52,
      max: 90,
      step: 1,
      unit: 'RSI',
    },
    {
      key: 'stop_loss_pct',
      label: 'Protective Stop Loss',
      helper: 'Automatically exit if price drops by this percentage from entry.',
      min: 0.5,
      max: 25,
      step: 0.5,
      unit: '%',
    },
    {
      key: 'take_profit_pct',
      label: 'Profit Target',
      helper: 'Automatically take profit if price rises by this percentage from entry.',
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
    const buyRule = Math.round(params.buy_rule ?? 1);
    const sellRule = Math.round(params.sell_rule ?? 1);
    const fastPeriod = Math.round(params.fast_period ?? 9);
    const slowPeriod = Math.round(params.slow_period ?? 21);
    const mult = params.std_dev ?? 2.0;
    const rsiPeriod = Math.round(params.rsi_period ?? 14);
    const oversold = params.rsi_oversold ?? 32;
    const overbought = params.rsi_overbought ?? 68;
    const stopLossPct = params.stop_loss_pct ?? 2.5;
    const takeProfitPct = params.take_profit_pct ?? 5.0;

    const minNeeded = Math.max(slowPeriod, rsiPeriod + 1) + 2;
    if (candles.length < minNeeded) {
      return {
        action: 'hold',
        reason: `Waiting for at least ${minNeeded} candles to evaluate custom rules.`,
        metadata: { candles_available: candles.length },
      };
    }

    const closes = candles.map((c) => c.close);
    const fastArr = sma(closes, fastPeriod);
    const slowArr = sma(closes, slowPeriod);
    const sigmas = stdDev(closes, slowPeriod, slowArr);
    const rsis = computeRsi(closes, rsiPeriod);

    const last = closes.length - 1;
    const prev = last - 1;
    const price = closes[last];
    const prevPrice = closes[prev];
    const fast = fastArr[last]!;
    const prevFast = fastArr[prev]!;
    const slow = slowArr[last]!;
    const prevSlow = slowArr[prev]!;
    const sigma = sigmas[last]!;
    const upper = slow + mult * sigma;
    const lower = slow - mult * sigma;
    const rsi = rsis[last]!;

    if (hasOpenPosition && entryPrice && entryPrice > 0) {
      const changePct = ((price - entryPrice) / entryPrice) * 100;
      if (changePct <= -stopLossPct) {
        return {
          action: 'sell',
          reason: `Protective stop loss triggered (${changePct.toFixed(2)}% below entry $${entryPrice.toFixed(2)}).`,
          metadata: { price: Number(price.toFixed(2)), rsi: Number(rsi.toFixed(1)) },
        };
      }
      if (changePct >= takeProfitPct) {
        return {
          action: 'sell',
          reason: `Profit target reached (+${changePct.toFixed(2)}% above entry $${entryPrice.toFixed(2)}).`,
          metadata: { price: Number(price.toFixed(2)), rsi: Number(rsi.toFixed(1)) },
        };
      }
    }

    // Evaluate custom buy rule
    let buyTriggered = false;
    let buyReason = '';
    if (buyRule === 1 && prevFast <= prevSlow && fast > slow) {
      buyTriggered = true;
      buyReason = `Custom Buy: Fast ${fastPeriod} MA crossed above Slow ${slowPeriod} MA.`;
    } else if (buyRule === 2 && prevPrice <= prevSlow && price > slow) {
      buyTriggered = true;
      buyReason = `Custom Buy: Price ($${price.toFixed(2)}) crossed above ${slowPeriod}-candle MA ($${slow.toFixed(2)}).`;
    } else if (buyRule === 3 && rsi <= oversold) {
      buyTriggered = true;
      buyReason = `Custom Buy: RSI (${rsi.toFixed(1)}) dropped to or below threshold (${oversold}).`;
    } else if (buyRule === 4 && price <= lower) {
      buyTriggered = true;
      buyReason = `Custom Buy: Price ($${price.toFixed(2)}) touched lower band ($${lower.toFixed(2)}).`;
    }

    if (buyTriggered) {
      return {
        action: 'buy',
        reason: buyReason,
        metadata: { price: Number(price.toFixed(2)), fast: Number(fast.toFixed(2)), slow: Number(slow.toFixed(2)), rsi: Number(rsi.toFixed(1)) },
      };
    }

    // Evaluate custom sell rule
    let sellTriggered = false;
    let sellReason = '';
    if (sellRule === 1 && prevFast >= prevSlow && fast < slow) {
      sellTriggered = true;
      sellReason = `Custom Sell: Fast ${fastPeriod} MA crossed below Slow ${slowPeriod} MA.`;
    } else if (sellRule === 2 && prevPrice >= prevSlow && price < slow) {
      sellTriggered = true;
      sellReason = `Custom Sell: Price ($${price.toFixed(2)}) crossed below ${slowPeriod}-candle MA ($${slow.toFixed(2)}).`;
    } else if (sellRule === 3 && rsi >= overbought) {
      sellTriggered = true;
      sellReason = `Custom Sell: RSI (${rsi.toFixed(1)}) reached or exceeded threshold (${overbought}).`;
    } else if (sellRule === 4 && price >= upper) {
      sellTriggered = true;
      sellReason = `Custom Sell: Price ($${price.toFixed(2)}) reached upper band ($${upper.toFixed(2)}).`;
    }

    if (sellTriggered) {
      return {
        action: 'sell',
        reason: sellReason,
        metadata: { price: Number(price.toFixed(2)), fast: Number(fast.toFixed(2)), slow: Number(slow.toFixed(2)), rsi: Number(rsi.toFixed(1)) },
      };
    }

    return {
      action: 'hold',
      reason: `Watching custom rules (${BUY_RULE_LABELS[buyRule] ?? 'Buy'} / ${SELL_RULE_LABELS[sellRule] ?? 'Sell'}) · RSI ${rsi.toFixed(1)}.`,
      metadata: { price: Number(price.toFixed(2)), fast: Number(fast.toFixed(2)), slow: Number(slow.toFixed(2)), rsi: Number(rsi.toFixed(1)) },
    };
  }

  computeIndicators(candles: Candle[], params: Record<string, number>): IndicatorPoint[] {
    const fastPeriod = Math.round(params.fast_period ?? 9);
    const slowPeriod = Math.round(params.slow_period ?? 21);
    const mult = params.std_dev ?? 2.0;
    const rsiPeriod = Math.round(params.rsi_period ?? 14);
    const closes = candles.map((c) => c.close);

    const fastArr = sma(closes, fastPeriod);
    const slowArr = sma(closes, slowPeriod);
    const sigmas = stdDev(closes, slowPeriod, slowArr);
    const rsis = computeRsi(closes, rsiPeriod);

    return candles.map((c, idx) => {
      const m = slowArr[idx];
      const s = sigmas[idx];
      return {
        timestamp: c.timestamp,
        primary: fastArr[idx],
        secondary: slowArr[idx],
        upper: m !== undefined && s !== undefined ? m + mult * s : undefined,
        lower: m !== undefined && s !== undefined ? m - mult * s : undefined,
        rsi: rsis[idx],
      };
    });
  }
}
