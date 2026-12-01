export type BotMode = 'backtest' | 'paper' | 'live';
export type OrderSide = 'buy' | 'sell';
export type OrderStatus = 'open' | 'filled' | 'canceled' | 'rejected';
export type LogLevel = 'INFO' | 'WARN' | 'ERROR';

export interface BotConfig {
  id: number;
  bot_mode: BotMode;
  is_running: boolean;
  live_confirmed: boolean;
  max_position_pct: number;
  max_open_positions: number;
  max_daily_drawdown_pct: number;
  updated_at: string;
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

export type StrategyType = 'trend_follow' | 'mean_reversion' | 'custom_rule';

export interface StrategyItem {
  id: number;
  name: string;
  strategy_type: StrategyType;
  display_name: string;
  symbol: string;
  timeframe: string;
  is_enabled: boolean;
  is_custom: boolean;
  params: Record<string, number>;
  summary: string;
  paramFields: StrategyParamField[];
  updated_at: string;
}

export interface BalanceItem {
  mode: 'paper' | 'live';
  asset: string;
  free: number;
  locked: number;
  unitPrice: number;
  usdValue: number;
  updated_at: string;
}

export interface DailyMetrics {
  trade_date: string;
  mode: 'paper' | 'live';
  starting_equity: number;
  realized_pnl: number;
  kill_switch_triggered: boolean;
}

export interface OrderItem {
  id: number;
  mode: BotMode;
  strategy_id: number;
  strategy_name?: string;
  exchange_order_id: string | null;
  symbol: string;
  side: OrderSide;
  qty: number;
  price: number;
  fee: number;
  status: OrderStatus;
  pnl: number | null;
  reason: string | null;
  created_at: string;
}

export interface SystemLogItem {
  id: number;
  level: LogLevel;
  source: string;
  message: string;
  created_at: string;
}

export interface SignalSnapshot {
  strategyId: number;
  name: string;
  displayName: string;
  symbol: string;
  timeframe: string;
  signal: {
    action: 'buy' | 'sell' | 'hold';
    reason: string;
    metadata: Record<string, number | string>;
  };
  lastPrice: number;
  source: 'coinbase' | 'synthetic_feed';
  evaluatedAt: string;
}

export interface DashboardData {
  config: BotConfig;
  strategies: StrategyItem[];
  balances: BalanceItem[];
  latestPrices: Record<string, number>;
  feedSource: 'coinbase' | 'synthetic_feed';
  totalEquity: number;
  dailyMetrics: DailyMetrics;
  orders: OrderItem[];
  logs: SystemLogItem[];
  signals: SignalSnapshot[];
  envStatus: {
    exchangeKeysConfigured: boolean;
    liveSecretRequired: boolean;
  };
}

export interface Candle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface IndicatorPoint {
  timestamp: number;
  primary?: number;
  secondary?: number;
  upper?: number;
  lower?: number;
  rsi?: number;
}

export interface BacktestSummary {
  strategyId: number;
  strategyName: string;
  symbol: string;
  timeframe: string;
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
  equityCurve: { timestamp: number; equity: number; price: number }[];
  trades: {
    timestamp: number;
    side: 'buy' | 'sell';
    price: number;
    qty: number;
    fee: number;
    pnl: number | null;
    reason: string;
  }[];
}
