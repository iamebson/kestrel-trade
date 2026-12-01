import type { AllowedSymbol, AllowedTimeframe } from '../core/models.ts';

export interface Candle {
  timestamp: number; // Unix ms
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface MarketFeedResult {
  symbol: AllowedSymbol;
  timeframe: AllowedTimeframe;
  candles: Candle[];
  source: 'coinbase' | 'synthetic_feed';
  lastPrice: number;
}

const GRANULARITY_SECONDS: Record<AllowedTimeframe, number> = {
  '5m': 300,
  '15m': 900,
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
};

const BASE_ANCHOR_PRICES: Record<AllowedSymbol, number> = {
  'BTC-USD': 96400,
  'ETH-USD': 3420,
  'SOL-USD': 218,
};

interface CacheEntry {
  fetchedAt: number;
  result: MarketFeedResult;
}

const candleCache = new Map<string, CacheEntry>();
const syntheticState = new Map<string, Candle[]>();

const CACHE_TTL_MS = 12_000;

export async function getCandles(
  symbol: AllowedSymbol,
  timeframe: AllowedTimeframe,
  limit = 120
): Promise<MarketFeedResult> {
  const key = `${symbol}:${timeframe}:${limit}`;
  const cached = candleCache.get(key);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.result;
  }

  const granularity = GRANULARITY_SECONDS[timeframe];

  // Coinbase Exchange supports 300, 900, 3600, 21600, 86400 (note 14400 = 4h is aggregated from 1h)
  const fetchGranularity = granularity === 14400 ? 3600 : granularity;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    const url = `https://api.exchange.coinbase.com/products/${encodeURIComponent(
      symbol
    )}/candles?granularity=${fetchGranularity}`;

    const response = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'KestrelTradeBot/1.0',
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (response.ok) {
      const raw = (await response.json()) as unknown;
      if (Array.isArray(raw) && raw.length >= 20) {
        let parsed: Candle[] = raw
          .map((row) => {
            if (!Array.isArray(row) || row.length < 6) return null;
            return {
              timestamp: Number(row[0]) * 1000,
              low: Number(row[1]),
              high: Number(row[2]),
              open: Number(row[3]),
              close: Number(row[4]),
              volume: Number(row[5]),
            };
          })
          .filter((c): c is Candle => c !== null && Number.isFinite(c.close))
          .sort((a, b) => a.timestamp - b.timestamp);

        if (granularity === 14400) {
          parsed = aggregateFourHour(parsed);
        }

        const sliced = parsed.slice(-limit);
        if (sliced.length >= 15) {
          const result: MarketFeedResult = {
            symbol,
            timeframe,
            candles: sliced,
            source: 'coinbase',
            lastPrice: sliced[sliced.length - 1].close,
          };
          candleCache.set(key, { fetchedAt: Date.now(), result });
          return result;
        }
      }
    }
  } catch {
    // Graceful fallback to deterministic synthetic market series below
  }

  const candles = getOrAdvanceSyntheticSeries(symbol, timeframe, limit);
  const result: MarketFeedResult = {
    symbol,
    timeframe,
    candles,
    source: 'synthetic_feed',
    lastPrice: candles[candles.length - 1].close,
  };
  candleCache.set(key, { fetchedAt: Date.now(), result });
  return result;
}

export async function getLatestPrice(symbol: AllowedSymbol): Promise<number> {
  const feed = await getCandles(symbol, '15m', 60);
  return feed.lastPrice;
}

function aggregateFourHour(hourly: Candle[]): Candle[] {
  const out: Candle[] = [];
  for (let i = 0; i < hourly.length; i += 4) {
    const chunk = hourly.slice(i, i + 4);
    if (chunk.length === 0) continue;
    out.push({
      timestamp: chunk[0].timestamp,
      open: chunk[0].open,
      high: Math.max(...chunk.map((c) => c.high)),
      low: Math.min(...chunk.map((c) => c.low)),
      close: chunk[chunk.length - 1].close,
      volume: chunk.reduce((acc, c) => acc + c.volume, 0),
    });
  }
  return out;
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function getOrAdvanceSyntheticSeries(
  symbol: AllowedSymbol,
  timeframe: AllowedTimeframe,
  limit: number
): Candle[] {
  const key = `${symbol}:${timeframe}`;
  const stepMs = GRANULARITY_SECONDS[timeframe] * 1000;
  const now = Date.now();
  const alignedNow = Math.floor(now / stepMs) * stepMs;
  const targetCount = Math.max(limit, 360);

  let existing = syntheticState.get(key);
  if (!existing) {
    const seed =
      symbol.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7) +
      GRANULARITY_SECONDS[timeframe];
    const rand = seededRandom(seed);
    const basePrice = BASE_ANCHOR_PRICES[symbol];
    const volScale = timeframe === '5m' ? 0.004 : timeframe === '15m' ? 0.0065 : timeframe === '1h' ? 0.011 : 0.018;

    const generated: Candle[] = [];
    let price = basePrice * (0.94 + rand() * 0.08);

    for (let i = targetCount - 1; i >= 0; i--) {
      const ts = alignedNow - i * stepMs;
      // Regime wave creates clear trend and mean-reversion cycles for strategy testing
      const regimeWave = Math.sin((targetCount - i) / 14) * volScale * 0.65;
      const shock = (rand() - 0.5) * 2 * volScale;
      const open = price;
      const close = Math.max(open * 0.5, open * (1 + regimeWave + shock));
      const wickUp = Math.abs(rand() * volScale * 0.6) * Math.max(open, close);
      const wickDown = Math.abs(rand() * volScale * 0.6) * Math.max(open, close);
      const high = Math.max(open, close) + wickUp;
      const low = Math.max(0.01, Math.min(open, close) - wickDown);
      const volume = Number((120 + rand() * 880).toFixed(2));

      generated.push({
        timestamp: ts,
        open: roundPrice(open),
        high: roundPrice(high),
        low: roundPrice(low),
        close: roundPrice(close),
        volume,
      });
      price = close;
    }

    syntheticState.set(key, generated);
    existing = generated;
  } else {
    // Advance latest candle gently so live paper polling shows realistic price movement
    const last = existing[existing.length - 1];
    const volScale = timeframe === '5m' ? 0.0025 : 0.004;
    const t = Math.floor(now / 5000);
    const pseudo = Math.sin(t * 1.37 + last.close) * 0.5;
    const nextClose = roundPrice(last.close * (1 + pseudo * volScale));

    if (alignedNow > last.timestamp) {
      existing.push({
        timestamp: alignedNow,
        open: last.close,
        high: Math.max(last.close, nextClose),
        low: Math.min(last.close, nextClose),
        close: nextClose,
        volume: roundPrice(180 + Math.abs(pseudo) * 400),
      });
      if (existing.length > 400) {
        existing.shift();
      }
    } else {
      last.close = nextClose;
      last.high = Math.max(last.high, nextClose);
      last.low = Math.min(last.low, nextClose);
    }
  }

  return existing.slice(-limit);
}

function roundPrice(val: number): number {
  if (val >= 1000) return Number(val.toFixed(2));
  if (val >= 10) return Number(val.toFixed(2));
  return Number(val.toFixed(4));
}
