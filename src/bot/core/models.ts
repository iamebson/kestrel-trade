import { z } from 'zod';

export type BotMode = 'backtest' | 'paper' | 'live';
export type OrderSide = 'buy' | 'sell';
export type OrderStatus = 'open' | 'filled' | 'canceled' | 'rejected';
export type LogLevel = 'INFO' | 'WARN' | 'ERROR';

export const ALLOWED_SYMBOLS = ['BTC-USD', 'ETH-USD', 'SOL-USD'] as const;
export const ALLOWED_TIMEFRAMES = ['5m', '15m', '1h', '4h', '1d'] as const;

export type AllowedSymbol = (typeof ALLOWED_SYMBOLS)[number];
export type AllowedTimeframe = (typeof ALLOWED_TIMEFRAMES)[number];

export interface BotConfigRow {
  id: number;
  bot_mode: BotMode;
  is_running: number;
  live_confirmed: number;
  max_position_pct: number;
  max_open_positions: number;
  max_daily_drawdown_pct: number;
  updated_at: string;
}

export interface StrategyRow {
  id: number;
  name: string;
  strategy_type: string;
  display_name: string;
  symbol: string;
  timeframe: string;
  is_enabled: number;
  is_custom: number;
  params_json: string;
  updated_at: string;
}

export interface BalanceRow {
  mode: 'paper' | 'live';
  asset: string;
  free: number;
  locked: number;
  updated_at: string;
}

export interface OrderRow {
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

export interface DailyMetricRow {
  trade_date: string;
  mode: 'paper' | 'live';
  starting_equity: number;
  realized_pnl: number;
  kill_switch_triggered: number;
}

export interface SystemLogRow {
  id: number;
  level: LogLevel;
  source: string;
  message: string;
  created_at: string;
}

export const BotConfigUpdateSchema = z.object({
  bot_mode: z.enum(['backtest', 'paper', 'live']).optional(),
  is_running: z.boolean().optional(),
  max_position_pct: z.number().min(0.5).max(50.0).optional(),
  max_open_positions: z.number().int().min(1).max(20).optional(),
  max_daily_drawdown_pct: z.number().min(0.5).max(25.0).optional(),
});

export const TrendFollowParamsSchema = z
  .object({
    fast_period: z.number().int().min(2).max(50),
    slow_period: z.number().int().min(5).max(200),
    stop_loss_pct: z.number().min(0.5).max(25.0),
    take_profit_pct: z.number().min(0.5).max(100.0),
  })
  .refine((data) => data.slow_period > data.fast_period, {
    message: 'Slow period must be strictly greater than fast period.',
    path: ['slow_period'],
  });

export const MeanReversionParamsSchema = z
  .object({
    lookback_period: z.number().int().min(5).max(100),
    std_dev: z.number().min(0.5).max(4.0),
    rsi_period: z.number().int().min(5).max(30),
    rsi_oversold: z.number().min(10).max(45),
    rsi_overbought: z.number().min(55).max(90),
  })
  .refine((data) => data.rsi_overbought > data.rsi_oversold, {
    message: 'RSI overbought threshold must be greater than oversold threshold.',
    path: ['rsi_overbought'],
  });

export const CustomRuleParamsSchema = z
  .object({
    buy_rule: z.number().int().min(1).max(4),
    sell_rule: z.number().int().min(1).max(4),
    fast_period: z.number().int().min(2).max(50),
    slow_period: z.number().int().min(5).max(200),
    std_dev: z.number().min(0.5).max(4.0),
    rsi_period: z.number().int().min(5).max(30),
    rsi_oversold: z.number().min(10).max(48),
    rsi_overbought: z.number().min(52).max(90),
    stop_loss_pct: z.number().min(0.5).max(25.0),
    take_profit_pct: z.number().min(0.5).max(100.0),
  })
  .refine((data) => data.slow_period > data.fast_period, {
    message: 'Slow average window must be strictly greater than fast average window.',
    path: ['slow_period'],
  })
  .refine((data) => data.rsi_overbought > data.rsi_oversold, {
    message: 'RSI sell threshold must be greater than RSI buy threshold.',
    path: ['rsi_overbought'],
  });

export const StrategyUpdateSchema = z.object({
  display_name: z.string().trim().min(2).max(80).optional(),
  symbol: z.enum(ALLOWED_SYMBOLS).optional(),
  timeframe: z.enum(ALLOWED_TIMEFRAMES).optional(),
  is_enabled: z.boolean().optional(),
  params: z.record(z.string(), z.number()).optional(),
});

export const CreateStrategySchema = z.object({
  display_name: z.string().trim().min(2, 'Strategy name must be at least 2 characters.').max(80),
  strategy_type: z.enum(['trend_follow', 'mean_reversion', 'custom_rule']),
  symbol: z.enum(ALLOWED_SYMBOLS),
  timeframe: z.enum(ALLOWED_TIMEFRAMES),
  is_enabled: z.boolean().default(true),
  params: z.record(z.string(), z.number()),
});

export const LiveConfirmSchema = z.object({
  confirm_no_withdrawals: z.literal(true),
  confirm_risk_limits: z.literal(true),
  secret: z.string().optional(),
});

export const BacktestRequestSchema = z.object({
  strategy_id: z.number().int().positive(),
  symbol: z.enum(ALLOWED_SYMBOLS),
  timeframe: z.enum(ALLOWED_TIMEFRAMES),
  candle_count: z.number().int().min(60).max(360).default(180),
  initial_capital: z.number().min(500).max(1000000).default(10000),
});

export function validateStrategyParams(strategyType: string, params: Record<string, unknown>): Record<string, number> {
  if (strategyType === 'trend_follow') {
    return TrendFollowParamsSchema.parse(params);
  }
  if (strategyType === 'mean_reversion') {
    return MeanReversionParamsSchema.parse(params);
  }
  if (strategyType === 'custom_rule') {
    return CustomRuleParamsSchema.parse(params);
  }
  throw new Error(`Unknown strategy type: ${strategyType}`);
}
