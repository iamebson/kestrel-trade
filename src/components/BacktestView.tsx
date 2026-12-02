import { useState } from 'react';
import { Play } from 'lucide-react';
import type { BacktestSummary, StrategyItem } from '../types/bot.ts';
import { EquityCurveChart } from './EquityCurveChart.tsx';

interface BacktestViewProps {
  strategies: StrategyItem[];
  onBacktestComplete: () => Promise<void>;
}

const SYMBOLS = ['BTC-USD', 'ETH-USD', 'SOL-USD'] as const;
const TIMEFRAMES = ['5m', '15m', '1h', '4h', '1d'] as const;

export function BacktestView({ strategies, onBacktestComplete }: BacktestViewProps) {
  const [strategyId, setStrategyId] = useState<number>(strategies[0]?.id ?? 1);
  const [symbol, setSymbol] = useState<string>(strategies[0]?.symbol ?? 'BTC-USD');
  const [timeframe, setTimeframe] = useState<string>(strategies[0]?.timeframe ?? '1h');
  const [candleCount, setCandleCount] = useState<number>(180);
  const [initialCapital, setInitialCapital] = useState<number>(10000);
  const [running, setRunning] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<BacktestSummary | null>(null);

  async function handleRun(e: React.FormEvent) {
    e.preventDefault();
    setRunning(true);
    setError(null);
    try {
      const res = await fetch('/api/backtest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          strategy_id: strategyId,
          symbol,
          timeframe,
          candle_count: candleCount,
          initial_capital: initialCapital,
        }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Backtest simulation failed.');
      setSummary(payload.summary);
      await onBacktestComplete();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRunning(false);
    }
  }

  const controlCls =
    'w-full h-10 px-3 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600';

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Historical Backtest Replay</h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
          Tests your saved strategy parameters and risk guardrails candle-by-candle against historical market data before risking paper or live capital.
        </p>
      </div>

      <form
        onSubmit={handleRun}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4 items-end"
      >
        <label className="block lg:col-span-2">
          <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Strategy</span>
          <select
            value={strategyId}
            onChange={(e) => {
              const id = Number(e.target.value);
              setStrategyId(id);
              const found = strategies.find((s) => s.id === id);
              if (found) {
                setSymbol(found.symbol);
                setTimeframe(found.timeframe);
              }
            }}
            className={controlCls}
          >
            {strategies.map((s) => (
              <option key={s.id} value={s.id}>
                {s.display_name}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Symbol</span>
          <select value={symbol} onChange={(e) => setSymbol(e.target.value)} className={controlCls}>
            {SYMBOLS.map((sym) => (
              <option key={sym} value={sym}>
                {sym}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Timeframe</span>
          <select value={timeframe} onChange={(e) => setTimeframe(e.target.value)} className={controlCls}>
            {TIMEFRAMES.map((tf) => (
              <option key={tf} value={tf}>
                {tf}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Candles</span>
          <input
            type="number"
            min={60}
            max={360}
            step={20}
            value={candleCount}
            onChange={(e) => setCandleCount(Number(e.target.value))}
            className={`${controlCls} font-mono tabular-nums`}
          />
        </label>

        <div className="flex items-end gap-2">
          <button
            type="submit"
            disabled={running}
            className="w-full h-10 inline-flex items-center justify-center gap-2 px-4 text-xs font-semibold text-white dark:text-slate-900 bg-slate-900 dark:bg-slate-100 rounded-md hover:bg-slate-800 dark:hover:bg-white disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{running ? 'Running...' : 'Run Backtest'}</span>
          </button>
        </div>
      </form>

      {error && (
        <div className="px-4 py-3 text-xs text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/70 rounded-lg">
          {error}
        </div>
      )}

      {!summary ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-10 text-center">
          <p className="text-sm font-medium text-slate-800 dark:text-slate-200">Ready to run historical replay</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
            Select a strategy, trading pair, and candle window above, then click Run Backtest to inspect simulated trades, drawdown, and equity growth.
          </p>
          <div className="mt-4 inline-flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>Starting Capital:</span>
            <input
              type="number"
              min={500}
              max={1000000}
              step={500}
              value={initialCapital}
              onChange={(e) => setInitialCapital(Number(e.target.value))}
              className="w-28 h-8 px-2 text-xs font-mono tabular-nums bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded"
            />
            <span>USD</span>
          </div>
        </div>
      ) : (
        <>
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
            <div className="p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Final Simulated Equity</p>
              <p className="mt-1.5 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                ${summary.finalEquity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                From ${summary.initialCapital.toLocaleString('en-US')} starting capital
              </p>
            </div>

            <div className="p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Return</p>
              <p
                className={`mt-1.5 text-2xl font-semibold font-mono tabular-nums ${
                  summary.totalReturnPct >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                }`}
              >
                {summary.totalReturnPct >= 0 ? '+' : ''}
                {summary.totalReturnPct.toFixed(2)}%
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {summary.source === 'coinbase' ? 'Coinbase historical candles' : 'Deterministic historical series'}
              </p>
            </div>

            <div className="p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Win Rate</p>
              <p className="mt-1.5 text-2xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                {summary.winRatePct.toFixed(1)}%
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {summary.winningTrades} wins / {summary.losingTrades} losses ({summary.totalTrades} orders)
              </p>
            </div>

            <div className="p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Max Peak-to-Trough Drawdown</p>
              <p className="mt-1.5 text-2xl font-semibold text-amber-700 dark:text-amber-400 font-mono tabular-nums">
                -{summary.maxDrawdownPct.toFixed(2)}%
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Evaluated across {summary.candles.length} candles</p>
            </div>
          </section>

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 sm:p-6">
            <div className="pb-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Simulated Equity Curve</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {summary.strategyName} · {summary.symbol} ({summary.timeframe})
              </p>
            </div>
            <div className="pt-4">
              <EquityCurveChart points={summary.equityCurve} initialCapital={summary.initialCapital} />
            </div>
          </section>

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
            <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Simulated Orders ({summary.trades.length})</h3>
            </div>
            {summary.trades.length === 0 ? (
              <div className="px-4 sm:px-6 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                No entry crossovers or band signals triggered during this candle window. Try widening the candle count or adjusting strategy parameters.
              </div>
            ) : (
              <>
                <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
                  {summary.trades.map((tr, idx) => (
                    <div key={idx} className="p-4 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`font-semibold capitalize ${
                            tr.side === 'buy' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                          }`}
                        >
                          {tr.side}
                        </span>
                        <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {new Date(tr.timestamp).toLocaleString('en-US', {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <div className="flex items-center justify-between font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        <span>
                          {tr.qty.toFixed(6)} @ $
                          {tr.price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                        <span
                          className={
                            tr.pnl === null
                              ? 'text-slate-400 dark:text-slate-500'
                              : tr.pnl >= 0
                              ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                              : 'text-red-700 dark:text-red-400 font-medium'
                          }
                        >
                          {tr.pnl === null ? '—' : `${tr.pnl >= 0 ? '+' : '-'}$${Math.abs(tr.pnl).toFixed(2)}`}
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-400">{tr.reason}</p>
                    </div>
                  ))}
                </div>

                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 px-4">Candle Time</th>
                        <th className="py-2.5 px-4">Side</th>
                        <th className="py-2.5 px-4 text-right">Quantity</th>
                        <th className="py-2.5 px-4 text-right">Fill Price</th>
                        <th className="py-2.5 px-4 text-right">Fee</th>
                        <th className="py-2.5 px-4 text-right">Realized PnL</th>
                        <th className="py-2.5 px-4">Signal Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                      {summary.trades.map((tr, idx) => (
                        <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                            {new Date(tr.timestamp).toLocaleString('en-US', {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </td>
                          <td
                            className={`py-2.5 px-4 font-semibold capitalize whitespace-nowrap ${
                              tr.side === 'buy' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                            }`}
                          >
                            {tr.side}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                            {tr.qty.toFixed(6)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                            ${tr.price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            ${tr.fee.toFixed(2)}
                          </td>
                          <td
                            className={`py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap ${
                              tr.pnl === null
                                ? 'text-slate-400 dark:text-slate-500'
                                : tr.pnl >= 0
                                ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                : 'text-red-700 dark:text-red-400 font-medium'
                            }`}
                          >
                            {tr.pnl === null ? '—' : `${tr.pnl >= 0 ? '+' : '-'}$${Math.abs(tr.pnl).toFixed(2)}`}
                          </td>
                          <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400">{tr.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
