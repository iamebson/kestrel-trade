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
          <h2 className="text-lg font-semibold text-slate-900">Trading Strategies</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Create custom rule strategies, toggle active modules, and tune parameters without editing code or config files.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowBuilder((prev) => !prev)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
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

  return (
    <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900">New Custom Strategy</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Choose a rule blueprint, select your pair and timeframe, and set risk bounds.
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="text-xs font-medium text-slate-500 hover:text-slate-900 whitespace-nowrap"
        >
          Cancel
        </button>
      </div>

      <div className="p-5 sm:p-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <label className="block sm:col-span-2">
            <span className="block text-xs font-medium text-slate-700 mb-1.5">Strategy Name</span>
            <input
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g., SOL Oversold Rebound"
              className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </label>

          <label className="block">
            <span className="block text-xs font-medium text-slate-700 mb-1.5">Trading Pair</span>
            <select
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
              className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            >
              {SYMBOLS.map((sym) => (
                <option key={sym} value={sym}>
                  {sym}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="block text-xs font-medium text-slate-700 mb-1.5">Timeframe</span>
            <select
              value={timeframe}
              onChange={(e) => setTimeframe(e.target.value)}
              className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            >
              {TIMEFRAMES.map((tf) => (
                <option key={tf} value={tf}>
                  {tf}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div>
          <span className="block text-xs font-medium text-slate-700 mb-2">Strategy Engine</span>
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
                    ? 'border-slate-900 bg-slate-50'
                    : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <p className="text-sm font-semibold text-slate-900">{opt.title}</p>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">{opt.desc}</p>
              </button>
            ))}
          </div>
        </div>

        {strategyType === 'custom_rule' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
            <label className="block">
              <span className="block text-xs font-medium text-slate-700 mb-1.5">Buy Entry Rule</span>
              <select
                value={params.buy_rule ?? 3}
                onChange={(e) => setParams((p) => ({ ...p, buy_rule: Number(e.target.value) }))}
                className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              >
                {BUY_RULES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-700 mb-1.5">Sell Exit Rule</span>
              <select
                value={params.sell_rule ?? 3}
                onChange={(e) => setParams((p) => ({ ...p, sell_rule: Number(e.target.value) }))}
                className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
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

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-slate-200">
          {Object.entries(params)
            .filter(([key]) => key !== 'buy_rule' && key !== 'sell_rule')
            .map(([key, val]) => (
              <label key={key} className="block">
                <span className="block text-xs font-medium text-slate-700 mb-1 capitalize">
                  {key.replace(/_/g, ' ')}
                </span>
                <input
                  type="number"
                  step={key.includes('std_dev') ? 0.1 : key.includes('pct') ? 0.5 : 1}
                  value={val}
                  onChange={(e) => setParams((p) => ({ ...p, [key]: Number(e.target.value) }))}
                  className="w-full h-9 px-3 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-md"
                />
              </label>
            ))}
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={isEnabled}
            onChange={(e) => setIsEnabled(e.target.checked)}
            className="rounded border-slate-300"
          />
          <span>Enable this strategy immediately after saving</span>
        </label>

        {error && (
          <div className="px-3.5 py-2.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md">
            {error}
          </div>
        )}
      </div>

      <div className="px-5 sm:px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-3">
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 transition-colors"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={submitting}
          className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors"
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

  return (
    <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-lg flex flex-col">
      <div className="p-5 sm:p-6 border-b border-slate-200 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-slate-900">{strategy.display_name}</h3>
            {strategy.is_custom && (
              <>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="text-xs font-medium text-blue-700">Custom</span>
              </>
            )}
          </div>
          <p className="text-sm text-slate-600 mt-1 leading-relaxed">{strategy.summary}</p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={isEnabled}
          disabled={saving}
          onClick={() => void handleToggle(!isEnabled)}
          className={`px-3.5 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap shrink-0 ${
            isEnabled
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
              : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
          }`}
        >
          {isEnabled ? 'Enabled' : 'Disabled'}
        </button>
      </div>

      <div className="p-5 sm:p-6 space-y-5 flex-1">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block">
            <span className="block text-xs font-medium text-slate-700 mb-1.5">Trading Pair</span>
            <select
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
              className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            >
              {SYMBOLS.map((sym) => (
                <option key={sym} value={sym}>
                  {sym}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="block text-xs font-medium text-slate-700 mb-1.5">Candle Timeframe</span>
            <select
              value={timeframe}
              onChange={(e) => setTimeframe(e.target.value)}
              className="w-full h-10 px-3 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            >
              {TIMEFRAMES.map((tf) => (
                <option key={tf} value={tf}>
                  {tf}
                </option>
              ))}
            </select>
          </label>
        </div>

        {strategy.strategy_type === 'custom_rule' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
            <label className="block">
              <span className="block text-xs font-medium text-slate-700 mb-1.5">Buy Entry Rule</span>
              <select
                value={params.buy_rule ?? 1}
                onChange={(e) => setParams((p) => ({ ...p, buy_rule: Number(e.target.value) }))}
                className="w-full h-10 px-3 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              >
                {BUY_RULES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="block text-xs font-medium text-slate-700 mb-1.5">Sell Exit Rule</span>
              <select
                value={params.sell_rule ?? 1}
                onChange={(e) => setParams((p) => ({ ...p, sell_rule: Number(e.target.value) }))}
                className="w-full h-10 px-3 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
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

        <div className="pt-2 border-t border-slate-200 space-y-4">
          {strategy.paramFields.map((field) => {
            const val = params[field.key] ?? field.min;
            return (
              <div key={field.key} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
                <div className="min-w-0">
                  <label htmlFor={`${strategy.id}-${field.key}`} className="block text-sm font-medium text-slate-800">
                    {field.label}
                  </label>
                  <p className="text-xs text-slate-500 mt-0.5">{field.helper}</p>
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
                    className="w-24 h-10 px-3 text-sm text-right font-mono tabular-nums bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                  {field.unit && (
                    <span className="text-xs text-slate-500 w-12">{field.unit}</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {error && (
          <div className="px-3.5 py-2.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md">
            {error}
          </div>
        )}

        {savedMsg && (
          <div className="px-3.5 py-2.5 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md">
            {savedMsg}
          </div>
        )}
      </div>

      <div className="px-5 sm:px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 rounded-b-lg">
        <span className="text-xs text-slate-500 font-mono tabular-nums">
          Last saved {strategy.updated_at}
        </span>

        <div className="flex items-center gap-2 shrink-0">
          {strategy.is_custom && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleDelete()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          )}
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            {saving ? 'Saving...' : 'Save Parameters'}
          </button>
        </div>
      </div>
    </form>
  );
}
