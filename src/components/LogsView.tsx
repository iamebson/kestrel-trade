import { useState } from 'react';
import { Search } from 'lucide-react';
import type { LogLevel, SystemLogItem } from '../types/bot.ts';

interface LogsViewProps {
  logs: SystemLogItem[];
  onRefresh: () => Promise<void>;
}

export function LogsView({ logs, onRefresh }: LogsViewProps) {
  const [levelFilter, setLevelFilter] = useState<'ALL' | LogLevel>('ALL');
  const [query, setQuery] = useState('');

  const filtered = logs.filter((item) => {
    if (levelFilter !== 'ALL' && item.level !== levelFilter) return false;
    if (query.trim() !== '') {
      const q = query.toLowerCase();
      return (
        item.message.toLowerCase().includes(q) ||
        item.source.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">System Logs</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Audit trail of configuration changes, risk guardrail decisions, order fills, and errors recorded in SQLite.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void onRefresh()}
          className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
        >
          Refresh Logs
        </button>
      </div>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-x-auto max-w-full">
            {(['ALL', 'INFO', 'WARN', 'ERROR'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setLevelFilter(lvl)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  levelFilter === lvl
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {lvl === 'ALL' ? 'All Levels' : lvl === 'WARN' ? 'Warnings' : lvl === 'ERROR' ? 'Errors' : 'Info'}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter logs by message or source..."
              className="w-full h-9 pl-9 pr-3 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-200 dark:border-slate-700 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="px-4 sm:px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">No matching log entries.</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Adjust the level filter or search term to view recorded system events.</p>
          </div>
        ) : (
          <>
            <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
              {filtered.map((entry) => (
                <div key={entry.id} className="p-4 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-semibold ${
                          entry.level === 'ERROR'
                            ? 'text-red-700 dark:text-red-400'
                            : entry.level === 'WARN'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {entry.level}
                      </span>
                      <span className="text-slate-300 dark:text-slate-700">·</span>
                      <span className="font-mono text-slate-600 dark:text-slate-400">{entry.source}</span>
                    </div>
                    <span className="font-mono tabular-nums text-slate-400 dark:text-slate-500">{entry.created_at}</span>
                  </div>
                  <p className="text-slate-800 dark:text-slate-200 leading-relaxed">{entry.message}</p>
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-4">Timestamp</th>
                    <th className="py-2.5 px-4">Level</th>
                    <th className="py-2.5 px-4">Source</th>
                    <th className="py-2.5 px-4">Message</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {filtered.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {entry.created_at}
                      </td>
                      <td
                        className={`py-2.5 px-4 font-semibold whitespace-nowrap ${
                          entry.level === 'ERROR'
                            ? 'text-red-700 dark:text-red-400'
                            : entry.level === 'WARN'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {entry.level}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap">{entry.source}</td>
                      <td className="py-2.5 px-4 text-slate-800 dark:text-slate-200">{entry.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
