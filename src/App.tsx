import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  FileText,
  History,
  LayoutDashboard,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  Play,
  Settings,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { BacktestView } from './components/BacktestView.tsx';
import { LogsView } from './components/LogsView.tsx';
import { OverviewView } from './components/OverviewView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { StrategiesView } from './components/StrategiesView.tsx';
import type { DashboardData } from './types/bot.ts';

type NavTab = 'overview' | 'strategies' | 'backtest' | 'logs' | 'settings';

const NAV_ITEMS: { id: NavTab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'strategies', label: 'Strategies', icon: SlidersHorizontal },
  { id: 'backtest', label: 'Backtest', icon: History },
  { id: 'logs', label: 'Logs', icon: FileText },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [engineBusy, setEngineBusy] = useState(false);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  const fetchDashboard = useCallback(async () => {
    try {
      const res = await fetch('/api/dashboard');
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Failed to load trading bot state.');
      setData(payload);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchDashboard();
    const timer = setInterval(() => {
      void fetchDashboard();
    }, 8000);
    return () => clearInterval(timer);
  }, [fetchDashboard]);

  async function handleToggleBot() {
    if (!data) return;
    setEngineBusy(true);
    setBannerMessage(null);
    try {
      const nextRunning = !data.config.is_running;
      const res = await fetch('/api/config', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_running: nextRunning }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Unable to change bot run state.');
      await fetchDashboard();
    } catch (err) {
      setBannerMessage((err as Error).message);
    } finally {
      setEngineBusy(false);
    }
  }

  async function handleRunCycleNow() {
    setEngineBusy(true);
    setBannerMessage(null);
    try {
      const res = await fetch('/api/engine/tick', { method: 'POST' });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Cycle execution failed.');
      if (Array.isArray(payload.messages) && payload.messages.length > 0) {
        setBannerMessage(payload.messages[0]);
      }
      await fetchDashboard();
    } catch (err) {
      setBannerMessage((err as Error).message);
    } finally {
      setEngineBusy(false);
    }
  }

  async function handleResetKillSwitch() {
    setEngineBusy(true);
    setBannerMessage(null);
    try {
      const res = await fetch('/api/risk/reset-kill-switch', { method: 'POST' });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Failed to reset kill switch.');
      await fetchDashboard();
    } catch (err) {
      setBannerMessage((err as Error).message);
    } finally {
      setEngineBusy(false);
    }
  }

  async function handleTestPaperOrder(strategyId: number, side: 'buy' | 'sell') {
    const res = await fetch('/api/paper/test-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ strategy_id: strategyId, side }),
    });
    const payload = await res.json();
    if (!res.ok) throw new Error(payload.error || 'Order rejected by risk manager.');
  }

  function selectTab(tab: NavTab) {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  }

  const activeNavLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label ?? 'Overview';
  const modeLabel =
    data?.config.bot_mode === 'live'
      ? 'Live Mode'
      : data?.config.bot_mode === 'backtest'
      ? 'Backtest Mode'
      : 'Paper Mode';

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-50 text-slate-900 overflow-x-clip">
      {/* Desktop Sidebar (collapsed into drawer on mobile & tablet < lg) */}
      <aside
        className={`hidden lg:flex lg:sticky lg:top-0 lg:h-screen shrink-0 bg-white border-r border-slate-200 flex-col justify-between transition-[width] duration-150 ${
          sidebarCollapsed ? 'lg:w-16' : 'lg:w-60'
        }`}
      >
        <div>
          <div
            className={`h-14 border-b border-slate-200 flex items-center ${
              sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-4'
            }`}
          >
            {!sidebarCollapsed && (
              <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
                Kestrel Trade
              </span>
            )}
            <button
              type="button"
              onClick={() => setSidebarCollapsed((prev) => !prev)}
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="inline-flex items-center justify-center w-8 h-8 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors shrink-0"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          </div>

          <nav className="p-2.5 flex flex-col gap-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectTab(item.id)}
                  title={sidebarCollapsed ? item.label : undefined}
                  aria-label={item.label}
                  className={`flex items-center ${
                    sidebarCollapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
                  } py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  {!sidebarCollapsed && <span>{item.label}</span>}
                </button>
              );
            })}
          </nav>
        </div>

        {data && !sidebarCollapsed && (
          <div className="p-5 border-t border-slate-200 space-y-1.5 text-xs">
            <div className="flex items-center justify-between text-slate-500">
              <span>Mode</span>
              <span className="font-semibold text-slate-900 capitalize">{data.config.bot_mode}</span>
            </div>
            <div className="flex items-center justify-between text-slate-500">
              <span>Loop State</span>
              <span
                className={`font-semibold ${
                  data.config.is_running ? 'text-emerald-700' : 'text-slate-600'
                }`}
              >
                {data.config.is_running ? 'Running' : 'Paused'}
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-500">
              <span>SQLite Store</span>
              <span className="font-mono text-slate-700">WAL Active</span>
            </div>
          </div>
        )}
      </aside>

      {/* Main Content Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-3 sm:gap-6">
          <div className="flex items-center gap-2.5 text-sm min-w-0">
            <button
              type="button"
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="lg:hidden inline-flex items-center justify-center w-9 h-9 -ml-1.5 rounded-md text-slate-700 hover:bg-slate-100 shrink-0"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>

            <span className="font-bold tracking-tight text-slate-900 lg:hidden truncate">
              Kestrel Trade
            </span>

            <span className="hidden lg:inline text-slate-500 whitespace-nowrap">Kestrel Trade</span>
            <span className="hidden sm:inline text-slate-300">/</span>
            <span className="hidden sm:inline font-semibold text-slate-900 whitespace-nowrap">
              {activeNavLabel}
            </span>
            {data && (
              <>
                <span aria-hidden="true" className="hidden md:inline text-slate-300 mx-1">·</span>
                <span className="hidden md:inline text-xs text-slate-500 whitespace-nowrap">
                  {modeLabel} · {data.config.is_running ? 'Running' : 'Paused'}
                </span>
              </>
            )}
          </div>

          {data && (
            <div className="flex items-center gap-2 shrink-0">
              {data.config.bot_mode !== 'backtest' && (
                <button
                  type="button"
                  disabled={engineBusy}
                  onClick={() => void handleRunCycleNow()}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Activity className="w-3.5 h-3.5" />
                  <span>Evaluate Now</span>
                </button>
              )}

              <button
                type="button"
                disabled={engineBusy || data.config.bot_mode === 'backtest'}
                onClick={() => void handleToggleBot()}
                className={`inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 sm:py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
                  data.config.is_running
                    ? 'bg-amber-600 text-white hover:bg-amber-700'
                    : 'bg-slate-900 text-white hover:bg-slate-800'
                }`}
              >
                {data.config.is_running ? (
                  <>
                    <Pause className="w-3.5 h-3.5" />
                    <span>Pause Bot</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" />
                    <span>Start Bot</span>
                  </>
                )}
              </button>
            </div>
          )}
        </header>

        {/* Mobile & Tablet Navigation Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden bg-white border-b border-slate-200 px-4 py-3 space-y-3">
            <nav className="grid grid-cols-2 gap-1.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectTab(item.id)}
                    className={`flex items-center gap-2 px-3 py-2.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700 bg-slate-50 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            {data && (
              <div className="pt-2.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span>
                  {modeLabel} · {data.config.is_running ? 'Running' : 'Paused'}
                </span>
                {data.config.bot_mode !== 'backtest' && (
                  <button
                    type="button"
                    disabled={engineBusy}
                    onClick={() => {
                      setMobileMenuOpen(false);
                      void handleRunCycleNow();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
                  >
                    <Activity className="w-3.5 h-3.5" />
                    <span>Evaluate Now</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto space-y-4">
          {bannerMessage && (
            <div className="px-4 py-2.5 text-xs text-slate-800 bg-white border border-slate-200 rounded-md flex items-center justify-between gap-4">
              <span>{bannerMessage}</span>
              <button
                type="button"
                onClick={() => setBannerMessage(null)}
                className="text-slate-500 hover:text-slate-900 font-medium whitespace-nowrap shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {loading ? (
            <div className="space-y-6">
              <div className="h-24 bg-white border border-slate-200 rounded-lg animate-pulse" />
              <div className="h-80 bg-white border border-slate-200 rounded-lg animate-pulse" />
            </div>
          ) : error || !data ? (
            <div className="bg-white border border-red-200 rounded-lg p-6">
              <p className="text-sm font-semibold text-red-900">Unable to reach trading engine API</p>
              <p className="text-xs text-red-700 mt-1">{error ?? 'Unknown error.'}</p>
              <button
                type="button"
                onClick={() => void fetchDashboard()}
                className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800"
              >
                Retry Connection
              </button>
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewView
                  data={data}
                  onRefresh={fetchDashboard}
                  onResetKillSwitch={handleResetKillSwitch}
                  onTestPaperOrder={handleTestPaperOrder}
                  onNavigate={selectTab}
                />
              )}
              {activeTab === 'strategies' && (
                <StrategiesView strategies={data.strategies} onUpdated={fetchDashboard} />
              )}
              {activeTab === 'backtest' && (
                <BacktestView strategies={data.strategies} onBacktestComplete={fetchDashboard} />
              )}
              {activeTab === 'logs' && (
                <LogsView logs={data.logs} onRefresh={fetchDashboard} />
              )}
              {activeTab === 'settings' && (
                <SettingsView data={data} onUpdated={fetchDashboard} />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
