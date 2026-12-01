import type { BotMode, OrderSide, OrderStatus } from '../core/models.ts';

export interface OrderRequest {
  mode: BotMode;
  strategyId: number;
  symbol: string;
  side: OrderSide;
  qty: number;
  price: number;
  reason: string;
}

export interface ExecutionResult {
  orderId: number | null;
  exchangeOrderId: string | null;
  status: OrderStatus;
  filledQty: number;
  filledPrice: number;
  fee: number;
  pnl: number | null;
  message: string;
}

export abstract class ExecutionAdapter {
  abstract readonly mode: BotMode;
  abstract executeOrder(req: OrderRequest): Promise<ExecutionResult>;
}
