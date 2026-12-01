import { useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import type { BotMode, DashboardData } from '../types/bot.ts';

interface SettingsViewProps {
  data: DashboardData;
  onUpdated: () => Promise<void>;
}

export function SettingsView({ data, onUpdated }: SettingsViewProps) {
  const [maxPosPct, setMaxPosPct] = useState<number>(data.config.max_position_pct);
  const [maxOpenPos, setMaxOpenPos] = useState<number>(data.config.max_open_positions);
  const [maxDrawdownPct, setMaxDrawdownPct] = useState<number>(data.config.max_daily_drawdown_pct);

  const [confirmNoWithdrawals, setConfirmNoWithdrawals] = useState(false);
  const [confirmRiskLimits, setConfirmRiskLimits] = useState(false);
  const [liveSecret, setLiveSecret] = useState('');

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  async function handleModeSwitch(nextMode: BotMode) {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/config', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bot_mode: nextMode }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Failed to switch mode.');
      setFeedback({ type: 'ok', text: `Switched trading mode to ${nextMode}.` });
      await onUpdated();
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveRisk(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/config', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          max_position_pct: maxPosPct,
          max_open_positions: maxOpenPos,
          max_daily_drawdown_pct: maxDrawdownPct,
        }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Failed to save risk guardrails.');
      setFeedback({ type: 'ok', text: 'Risk guardrails validated and saved.' });
      await onUpdated();
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmLive(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/live/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          confirm_no_withdrawals: confirmNoWithdrawals,
          confirm_risk_limits: confirmRiskLimits,
          secret: liveSecret,
        }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Live confirmation failed.');
      setLiveSecret('');
      setFeedback({ type: 'ok', text: 'Live mode safety readiness confirmed. You can now select Live mode.' });
      await onUpdated();
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokeLive() {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/live/revoke', { method: 'POST' });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Failed to revoke live confirmation.');
      setConfirmNoWithdrawals(false);
      setConfirmRiskLimits(false);
      setFeedback({ type: 'ok', text: 'Live confirmation revoked and bot returned to safe mode.' });
      await onUpdated();
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function handleResetPaper() {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/paper/reset', { method: 'POST' });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Failed to reset paper account.');
      setFeedback({ type: 'ok', text: 'Paper account reset to $10,000.00 USD.' });
      await onUpdated();
    } catch (err) {
      setFeedback({ type: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">Bot Settings & Risk Guardrails</h2>
        <p className="text-sm text-slate-600 mt-0.5">
          Control execution mode, capital protection limits, and live exchange safety checks.
        </p>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 text-xs rounded-lg border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Execution Mode Switcher */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900">Execution Mode</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Identical strategy and risk logic runs across all three modes, routed to the selected execution adapter.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {(
            [
              {
                id: 'backtest',
                title: 'Backtest',
                desc: 'Replays historical candles without touching live or paper balances.',
              },
              {
                id: 'paper',
                title: 'Paper',
                desc: 'Uses live market prices with simulated USD and crypto balances in SQLite.',
              },
              {
                id: 'live',
                title: 'Live',
                desc: 'Routes real orders to exchange credentials after safety confirmation.',
              },
            ] as const
          ).map((item) => {
            const active = data.config.bot_mode === item.id;
            const disabled = busy || (item.id === 'live' && !data.config.live_confirmed);
            return (
              <button
                key={item.id}
                type="button"
                disabled={disabled}
                onClick={() => void handleModeSwitch(item.id)}
                className={`text-left p-4 rounded-lg border transition-colors ${
                  active
                    ? 'border-slate-900 bg-slate-50'
                    : 'border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-55 disabled:cursor-not-allowed'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900">{item.title}</span>
                  <span className={`text-xs font-medium ${active ? 'text-blue-700' : 'text-slate-400'}`}>
                    {active ? 'Active' : item.id === 'live' && !data.config.live_confirmed ? 'Locked' : 'Select'}
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">{item.desc}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Risk Guardrails */}
      <form onSubmit={handleSaveRisk} className="bg-white border border-slate-200 rounded-lg">
        <div className="p-6 border-b border-slate-200">
          <h3 className="text-base font-semibold text-slate-900">Risk Guardrails</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Enforced before every buy order across Paper and Live execution adapters.
          </p>
        </div>

        <div className="p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <label htmlFor="max-pos-pct" className="block text-sm font-medium text-slate-800">
                Max Position Size (% of Equity)
              </label>
              <p className="text-xs text-slate-500 mt-0.5">
                Maximum percentage of total account equity allocated to a single trade (0.5% – 50%).
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <input
                id="max-pos-pct"
                type="number"
                min={0.5}
                max={50}
                step={0.5}
                value={maxPosPct}
                onChange={(e) => setMaxPosPct(Number(e.target.value))}
                className="w-24 h-10 px-3 text-sm text-right font-mono tabular-nums border border-slate-200 rounded-md"
              />
              <span className="text-xs text-slate-500 w-6">%</span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-slate-200">
            <div>
              <label htmlFor="max-open-pos" className="block text-sm font-medium text-slate-800">
                Max Open Positions
              </label>
              <p className="text-xs text-slate-500 mt-0.5">
                Maximum number of distinct crypto assets held simultaneously (1 – 20).
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <input
                id="max-open-pos"
                type="number"
                min={1}
                max={20}
                step={1}
                value={maxOpenPos}
                onChange={(e) => setMaxOpenPos(Number(e.target.value))}
                className="w-24 h-10 px-3 text-sm text-right font-mono tabular-nums border border-slate-200 rounded-md"
              />
              <span className="text-xs text-slate-500 w-6">pos</span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-slate-200">
            <div>
              <label htmlFor="max-dd-pct" className="block text-sm font-medium text-slate-800">
                Daily Drawdown Kill Switch
              </label>
              <p className="text-xs text-slate-500 mt-0.5">
                Automatically pauses the bot and blocks new buys if daily realized loss hits this threshold (0.5% – 25%).
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <input
                id="max-dd-pct"
                type="number"
                min={0.5}
                max={25}
                step={0.5}
                value={maxDrawdownPct}
                onChange={(e) => setMaxDrawdownPct(Number(e.target.value))}
                className="w-24 h-10 px-3 text-sm text-right font-mono tabular-nums border border-slate-200 rounded-md"
              />
              <span className="text-xs text-slate-500 w-6">%</span>
            </div>
          </div>
        </div>

        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex justify-end rounded-b-lg">
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors"
          >
            Save Risk Guardrails
          </button>
        </div>
      </form>

      {/* Live Trading Safety Confirmation */}
      <section className="bg-white border border-slate-200 rounded-lg">
        <div className="p-6 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            {data.config.live_confirmed ? (
              <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            ) : (
              <Lock className="w-5 h-5 text-slate-500 shrink-0 mt-0.5" />
            )}
            <div>
              <h3 className="text-base font-semibold text-slate-900">Live Trading Safety Confirmation</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Exchange credentials stay exclusively in server environment variables and must have withdrawal permissions disabled.
              </p>
            </div>
          </div>

          <span
            className={`text-xs font-semibold whitespace-nowrap ${
              data.config.live_confirmed ? 'text-emerald-700' : 'text-slate-500'
            }`}
          >
            {data.config.live_confirmed ? 'Confirmed' : 'Not Confirmed'}
          </span>
        </div>

        <div className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs border-b border-slate-200 pb-4">
            <div>
              <span className="text-slate-500">Server Exchange API Keys: </span>
              <span className={`font-semibold ${data.envStatus.exchangeKeysConfigured ? 'text-emerald-700' : 'text-amber-700'}`}>
                {data.envStatus.exchangeKeysConfigured ? 'Configured in environment' : 'Not set in environment'}
              </span>
            </div>
            <div>
              <span className="text-slate-500">Live Passphrase Guard: </span>
              <span className="font-semibold text-slate-800">
                {data.envStatus.liveSecretRequired ? 'Required (LIVE_MODE_SECRET set)' : 'Checklist confirmation'}
              </span>
            </div>
          </div>

          {data.config.live_confirmed ? (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <p className="text-xs text-slate-600">
                Live confirmation is active. You may switch Execution Mode to Live above, or revoke access at any time.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRevokeLive()}
                className="px-4 py-2 text-xs font-semibold text-red-800 bg-red-50 border border-red-200 rounded-md hover:bg-red-100 transition-colors whitespace-nowrap"
              >
                Revoke Live Confirmation
              </button>
            </div>
          ) : (
            <form onSubmit={handleConfirmLive} className="space-y-3">
              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmNoWithdrawals}
                  onChange={(e) => setConfirmNoWithdrawals(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300"
                />
                <span>I confirm my exchange API keys have withdrawal permissions disabled (trade-only permissions).</span>
              </label>

              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmRiskLimits}
                  onChange={(e) => setConfirmRiskLimits(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300"
                />
                <span>I have verified max position size, max open positions, and daily drawdown kill switch thresholds.</span>
              </label>

              {data.envStatus.liveSecretRequired && (
                <label className="block pt-1">
                  <span className="block text-xs font-medium text-slate-700 mb-1">
                    Live Mode Confirmation Passphrase
                  </span>
                  <input
                    type="password"
                    value={liveSecret}
                    onChange={(e) => setLiveSecret(e.target.value)}
                    placeholder="Enter server LIVE_MODE_SECRET"
                    className="w-full sm:w-72 h-9 px-3 text-xs border border-slate-200 rounded-md"
                  />
                </label>
              )}

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={busy || !confirmNoWithdrawals || !confirmRiskLimits}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors"
                >
                  Confirm Live Readiness
                </button>
              </div>
            </form>
          )}
        </div>
      </section>

      {/* Paper Account Maintenance */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900">Paper Ledger Reset</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Restore simulated paper balances to $10,000.00 USD and clear today&apos;s paper drawdown counter.
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleResetPaper()}
          className="px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
        >
          Reset Paper Account
        </button>
      </section>
    </div>
  );
}
