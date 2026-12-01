import type { Candle } from '../data/market_feed.ts';

export type SignalAction = 'buy' | 'sell' | 'hold';

export interface Signal {
  action: SignalAction;
  reason: string;
  metadata: Record<string, number | string>;
}

export interface StrategyParamField {
  key: string;
  label: string;
  helper: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
}

export interface IndicatorPoint {
  timestamp: number;
  primary?: number;
  secondary?: number;
  upper?: number;
  lower?: number;
  rsi?: number;
}

export abstract class BaseStrategy {
  abstract readonly name: string;
  abstract readonly displayName: string;
  abstract readonly summary: string;
  abstract readonly paramFields: StrategyParamField[];

  abstract analyze(
    candles: Candle[],
    params: Record<string, number>,
    hasOpenPosition?: boolean,
    entryPrice?: number | null
  ): Signal;

  abstract computeIndicators(
    candles: Candle[],
    params: Record<string, number>
  ): IndicatorPoint[];
}

export function sma(values: number[], period: number): (number | undefined)[] {
  const out: (number | undefined)[] = new Array(values.length).fill(undefined);
  if (period <= 0 || values.length < period) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) {
      sum -= values[i - period];
    }
    if (i >= period - 1) {
      out[i] = sum / period;
    }
  }
  return out;
}

export function stdDev(values: number[], period: number, means: (number | undefined)[]): (number | undefined)[] {
  const out: (number | undefined)[] = new Array(values.length).fill(undefined);
  if (period <= 1 || values.length < period) return out;
  for (let i = period - 1; i < values.length; i++) {
    const mean = means[i];
    if (mean === undefined) continue;
    let sqSum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const diff = values[j] - mean;
      sqSum += diff * diff;
    }
    out[i] = Math.sqrt(sqSum / period);
  }
  return out;
}

export function computeRsi(closes: number[], period: number): (number | undefined)[] {
  const out: (number | undefined)[] = new Array(closes.length).fill(undefined);
  if (closes.length <= period) return out;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const change = closes[i] - closes[i - 1];
    if (change >= 0) gainSum += change;
    else lossSum += Math.abs(change);
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;

  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < closes.length; i++) {
    const change = closes[i] - closes[i - 1];
    const gain = change > 0 ? change : 0;
    const loss = change < 0 ? Math.abs(change) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }

  return out;
}
