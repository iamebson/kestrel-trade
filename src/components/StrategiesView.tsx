import { useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type { StrategyItem, StrategyType } from '../types/bot.ts';

interface StrategiesViewProps {
  strategies: StrategyItem[];
  onUpdated: () => Promise<void>;
}

const SYMBOLS = ['BTC-USD', 'ETH-USD', 'SOL-USD'] as const;
const TIMEFRAMES = ['5m', '15m', '1h', '4h', '1d'] as const;

const BUY_RULES = [
  { id: 1, label: 'Fast MA crosses above Slow MA' },
  { id: 2, label: 'Price crosses above Baseline MA' },
  { id: 3, label: 'RSI drops below Buy Threshold' },
  { id: 4, label: 'Price touches Lower Bollinger Band' },
] as const;

const SELL_RULES = [
  { id: 1, label: 'Fast MA crosses below Slow MA' },
  { id: 2, label: 'Price crosses below Baseline MA' },
  { id: 3, label: 'RSI rises above Sell Threshold' },
  { id: 4, label: 'Price touches Upper Bollinger Band' },
] as const;

const DEFAULT_PARAMS_BY_TYPE: Record<StrategyType, Record<string, number>> = {
  custom_rule: {
    buy_rule: 3,
    sell_rule: 3,
    fast_period: 9,
    slow_period: 21,
    std_dev: 2.0,
    rsi_period: 14,
    rsi_oversold: 32,
    rsi_overbought: 68,
    stop_loss_pct: 2.5,
    take_profit_pct: 5.0,
  },
  trend_follow: {
    fast_period: 9,
    slow_period: 21,
    stop_loss_pct: 2.5,
    take_profit_pct: 5.0,
  },
  mean_reversion: {
    lookback_period: 20,
    std_dev: 2.0,
    rsi_period: 14,
    rsi_oversold: 32,
    rsi_overbought: 68,
  },
};

export function StrategiesView({ strategies, onUpdated }: StrategiesViewProps) {
  const [showBuilder, setShowBuilder] = useState(false);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Trading Strategies</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Create custom rule strategies, toggle active modules, and tune parameters without editing code or config files.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowBuilder((prev) => !prev)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white dark:text-slate-900 bg-slate-900 dark:bg-slate-100 rounded-md hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0"
        >
          {showBuilder ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
          <span>{showBuilder ? 'Close Builder' : 'Create Custom Strategy'}</span>
        </button>
      </div>

      {showBuilder && (
        <CreateStrategyForm
          onCreated={async () => {
            setShowBuilder(false);
            await onUpdated();
          }}
          onCancel={() => setShowBuilder(false)}
        />
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {strategies.map((strategy) => (
          <StrategyCard key={strategy.id} strategy={strategy} onUpdated={onUpdated} />
        ))}
      </div>
    </div>
  );
}

function CreateStrategyForm({
  onCreated,
  onCancel,
}: {
  onCreated: () => Promise<void>;
  onCancel: () => void;
}) {
  const [displayName, setDisplayName] = useState('');
  const [strategyType, setStrategyType] = useState<StrategyType>('custom_rule');
  const [symbol, setSymbol] = useState<string>('SOL-USD');
  const [timeframe, setTimeframe] = useState<string>('15m');
  const [isEnabled, setIsEnabled] = useState(true);
  const [params, setParams] = useState<Record<string, number>>({ ...DEFAULT_PARAMS_BY_TYPE.custom_rule });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleTypeChange(nextType: StrategyType) {
    setStrategyType(nextType);
    setParams({ ...DEFAULT_PARAMS_BY_TYPE[nextType] });
    setError(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/strategies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          display_name: displayName.trim(),
          strategy_type: strategyType,
          symbol,
          timeframe,
          is_enabled: isEnabled,
          params,
        }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Unable to create custom strategy.');
      await onCreated();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  const inputCls =
    'w-full h-10 px-3 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600';

  return (
    <form onSubmit={handleSubmit} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
      <div className="px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">New Custom Strategy</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Choose a rule blueprint, select your pair and timeframe, and set risk bounds.
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
        >
          Cancel
        </button>
      </div>

      <div className="p-5 sm:p-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <label className="block sm:col-span-2">
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Strategy Name</span>
            <input
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g., SOL Oversold Rebound"
              className={`${inputCls} placeholder:text-slate-400 dark:placeholder:text-slate-500`}
            />
          </label>

          <label className="block">
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Trading Pair</span>
            <select value={symbol} onChange={(e) => setSymbol(e.target.value)} className={inputCls}>
              {SYMBOLS.map((sym) => (
                <option key={sym} value={sym}>
                  {sym}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Timeframe</span>
            <select value={timeframe} onChange={(e) => setTimeframe(e.target.value)} className={inputCls}>
              {TIMEFRAMES.map((tf) => (
                <option key={tf} value={tf}>
                  {tf}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div>
          <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">Strategy Engine</span>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {(
              [
                {
                  id: 'custom_rule',
                  title: 'Custom Rule Builder',
                  desc: 'Mix and match Buy and Sell rules across MA, RSI, and Bollinger Bands.',
                },
                {
                  id: 'trend_follow',
                  title: 'Trend Following',
                  desc: 'Fast vs Slow moving average crossover with stop loss and take profit.',
                },
                {
                  id: 'mean_reversion',
                  title: 'Mean Reversion',
                  desc: 'Bollinger band extremes confirmed by RSI overbought/oversold thresholds.',
                },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleTypeChange(opt.id)}
                className={`text-left p-3.5 rounded-md border transition-colors ${
                  strategyType === opt.id
                    ? 'border-slate-900 dark:border-slate-100 bg-slate-50 dark:bg-slate-800'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{opt.title}</p>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">{opt.desc}</p>
              </button>
            ))}
          </div>
        </div>

        {strategyType === 'custom_rule' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
            <label className="block">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Buy Entry Rule</span>
              <select
                value={params.buy_rule ?? 3}
                onChange={(e) => setParams((p) => ({ ...p, buy_rule: Number(e.target.value) }))}
                className={inputCls}
              >
                {BUY_RULES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Sell Exit Rule</span>
              <select
                value={params.sell_rule ?? 3}
                onChange={(e) => setParams((p) => ({ ...p, sell_rule: Number(e.target.value) }))}
                className={inputCls}
              >
                {SELL_RULES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
          {Object.entries(params)
            .filter(([key]) => key !== 'buy_rule' && key !== 'sell_rule')
            .map(([key, val]) => (
              <label key={key} className="block">
                <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1 capitalize">
                  {key.replace(/_/g, ' ')}
                </span>
                <input
                  type="number"
                  step={key.includes('std_dev') ? 0.1 : key.includes('pct') ? 0.5 : 1}
                  value={val}
                  onChange={(e) => setParams((p) => ({ ...p, [key]: Number(e.target.value) }))}
                  className="w-full h-9 px-3 text-sm font-mono tabular-nums bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md"
                />
              </label>
            ))}
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={isEnabled}
            onChange={(e) => setIsEnabled(e.target.checked)}
            className="rounded border-slate-300 dark:border-slate-600"
          />
          <span>Enable this strategy immediately after saving</span>
        </label>

        {error && (
          <div className="px-3.5 py-2.5 text-xs text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/70 rounded-md">
            {error}
          </div>
        )}
      </div>

      <div className="px-5 sm:px-6 py-4 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-3">
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={submitting}
          className="px-4 py-2 text-xs font-semibold text-white dark:text-slate-900 bg-slate-900 dark:bg-slate-100 rounded-md hover:bg-slate-800 dark:hover:bg-white disabled:opacity-50 transition-colors"
        >
          {submitting ? 'Creating...' : 'Create Strategy'}
        </button>
      </div>
    </form>
  );
}

function StrategyCard({
  strategy,
  onUpdated,
}: {
  strategy: StrategyItem;
  onUpdated: () => Promise<void>;
}) {
  const [symbol, setSymbol] = useState<string>(strategy.symbol);
  const [timeframe, setTimeframe] = useState<string>(strategy.timeframe);
  const [isEnabled, setIsEnabled] = useState<boolean>(strategy.is_enabled);
  const [params, setParams] = useState<Record<string, number>>({ ...strategy.params });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  async function handleToggle(nextVal: boolean) {
    setIsEnabled(nextVal);
    setError(null);
    setSavedMsg(null);
    setSaving(true);
    try {
      const res = await fetch(`/api/strategies/${strategy.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_enabled: nextVal }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Failed to update strategy toggle.');
      setSavedMsg(nextVal ? 'Strategy enabled.' : 'Strategy paused.');
      await onUpdated();
    } catch (err) {
      setIsEnabled(!nextVal);
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSavedMsg(null);
    setSaving(true);
    try {
      const res = await fetch(`/api/strategies/${strategy.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          timeframe,
          is_enabled: isEnabled,
          params,
        }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Failed to save strategy parameters.');
      setSavedMsg('Parameters validated and saved.');
      await onUpdated();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    setError(null);
    setSavedMsg(null);
    setSaving(true);
    try {
      const res = await fetch(`/api/strategies/${strategy.id}`, { method: 'DELETE' });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Unable to delete custom strategy.');
      await onUpdated();
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  }

  const selectCls =
    'w-full h-10 px-3 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600';

  return (
    <form onSubmit={handleSave} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-col">
      <div className="p-5 sm:p-6 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{strategy.display_name}</h3>
            {strategy.is_custom && (
              <>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                <span className="text-xs font-medium text-blue-700 dark:text-blue-400">Custom</span>
              </>
            )}
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">{strategy.summary}</p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={isEnabled}
          disabled={saving}
          onClick={() => void handleToggle(!isEnabled)}
          className={`px-3.5 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 ${
            isEnabled
              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/60'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700'
          }`}
        >
          {isEnabled ? 'Enabled' : 'Disabled'}
        </button>
      </div>

      <div className="p-5 sm:p-6 space-y-5 flex-1">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Trading Pair</span>
            <select value={symbol} onChange={(e) => setSymbol(e.target.value)} className={selectCls}>
              {SYMBOLS.map((sym) => (
                <option key={sym} value={sym}>
                  {sym}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Candle Timeframe</span>
            <select value={timeframe} onChange={(e) => setTimeframe(e.target.value)} className={selectCls}>
              {TIMEFRAMES.map((tf) => (
                <option key={tf} value={tf}>
                  {tf}
                </option>
              ))}
            </select>
          </label>
        </div>

        {strategy.strategy_type === 'custom_rule' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
            <label className="block">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Buy Entry Rule</span>
              <select
                value={params.buy_rule ?? 1}
                onChange={(e) => setParams((p) => ({ ...p, buy_rule: Number(e.target.value) }))}
                className="w-full h-10 px-3 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              >
                {BUY_RULES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">Sell Exit Rule</span>
              <select
                value={params.sell_rule ?? 1}
                onChange={(e) => setParams((p) => ({ ...p, sell_rule: Number(e.target.value) }))}
                className="w-full h-10 px-3 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              >
                {SELL_RULES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-4">
          {strategy.paramFields.map((field) => {
            const val = params[field.key] ?? field.min;
            return (
              <div key={field.key} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
                <div className="min-w-0">
                  <label htmlFor={`${strategy.id}-${field.key}`} className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                    {field.label}
                  </label>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{field.helper}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <input
                    id={`${strategy.id}-${field.key}`}
                    type="number"
                    min={field.min}
                    max={field.max}
                    step={field.step}
                    value={val}
                    onChange={(e) => {
                      const num = Number(e.target.value);
                      setParams((prev) => ({ ...prev, [field.key]: Number.isFinite(num) ? num : field.min }));
                    }}
                    className="w-24 h-10 px-3 text-sm text-right font-mono tabular-nums bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                  {field.unit && (
                    <span className="text-xs text-slate-500 dark:text-slate-400 w-12">{field.unit}</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {error && (
          <div className="px-3.5 py-2.5 text-xs text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/70 rounded-md">
            {error}
          </div>
        )}

        {savedMsg && (
          <div className="px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/70 rounded-md">
            {savedMsg}
          </div>
        )}
      </div>

      <div className="px-5 sm:px-6 py-4 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 rounded-b-lg">
        <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
          Last saved {strategy.updated_at}
        </span>

        <div className="flex items-center gap-2 shrink-0">
          {strategy.is_custom && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleDelete()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 dark:text-red-300 bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800 rounded-md hover:bg-red-50 dark:hover:bg-red-950/60 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          )}
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-xs font-semibold text-white dark:text-slate-900 bg-slate-900 dark:bg-slate-100 rounded-md hover:bg-slate-800 dark:hover:bg-white disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            {saving ? 'Saving...' : 'Save Parameters'}
          </button>
        </div>
      </div>
    </form>
  );
}
