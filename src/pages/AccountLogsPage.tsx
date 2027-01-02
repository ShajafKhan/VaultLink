import { useEffect, useMemo, useState } from 'react';
import { Breadcrumb } from '../components/Breadcrumb';
import { ConfirmModal } from '../components/ConfirmModal';
import {
  ActivityIcon,
  ChevronLeftIcon,
  DownloadIcon,
  SearchIcon,
  TrashIcon,
} from '../components/Icons';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { TextDecode } from '../components/ui/text-motion';
import {
  ACCOUNT_ACTIVITY_LABELS,
  type AccountLogEntry,
  clearAccountLogs,
  getAccountActivityCategory,
  getAccountLogs,
} from '../lib/activityLog';
import { formatExactDateTime } from '../lib/vaultFs';
import type { AuthUser } from '../shared/schemas';

interface AccountLogsPageProps {
  user?: AuthUser | null;
  authChecked?: boolean;
  onNavigate: (path: string) => void;
}

type AccountLogFilter = 'all' | 'auth' | 'vaults' | 'links';

export function AccountLogsPage({
  user = null,
  authChecked = false,
  onNavigate,
}: AccountLogsPageProps) {
  const [logs, setLogs] = useState<AccountLogEntry[]>([]);
  const [filter, setFilter] = useState<AccountLogFilter>('all');
  const [query, setQuery] = useState('');
  const [clearOpen, setClearOpen] = useState(false);

  useEffect(() => {
    setLogs(getAccountLogs(user?.id ?? null));
  }, [user?.id]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return logs.filter((entry) => {
      if (filter !== 'all' && getAccountActivityCategory(entry.action) !== filter) return false;
      if (!q) return true;
      const label = ACCOUNT_ACTIVITY_LABELS[entry.action].toLowerCase();
      return (
        label.includes(q) ||
        (entry.vaultId ?? '').toLowerCase().includes(q) ||
        (entry.detail ?? '').toLowerCase().includes(q)
      );
    });
  }, [logs, filter, query]);

  function handleExport() {
    const blob = new Blob([JSON.stringify({ scope: 'local_browser', events: logs }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'vaultlink-account-logs.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function handleConfirmClear() {
    clearAccountLogs();
    setLogs([]);
    setClearOpen(false);
  }

  return (
    <div className="space-y-6 content-reveal">
      <div className="space-y-3">
        <Breadcrumb
          items={[
            { label: 'Home', href: '/' },
            { label: 'Dashboard', href: '/dashboard' },
            { label: 'Activity Logs', href: '/dashboard/logs' },
          ]}
          onNavigate={onNavigate}
        />
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => onNavigate('/dashboard')}
              className="btn-transition inline-flex items-center gap-1 text-xs font-medium hover:underline min-h-[36px] cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              <ChevronLeftIcon className="w-3.5 h-3.5" />
              <span>Back to Dashboard</span>
            </button>
            <h1 className="text-2xl sm:text-3xl font-semibold flex items-center gap-2.5">
              <ActivityIcon className="w-6 h-6 shrink-0" />
              <span>Account Activity Logs</span>
            </h1>
            <p className="text-xs max-w-[68ch]" style={{ color: 'var(--text-secondary)' }}>
              {authChecked && user ? `${user.email} · ` : ''}
              Local browser activity history (opaque metadata only: no passphrases, keys, or filenames).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" disabled={logs.length === 0} onClick={handleExport}>
              <DownloadIcon className="w-4 h-4" />
              Export JSON
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={logs.length === 0}
              onClick={() => setClearOpen(true)}
              className="border-[var(--status-danger)]/45 text-[var(--status-danger)] hover:bg-[var(--status-danger)]/8"
            >
              <TrashIcon className="w-4 h-4" />
              Clear
            </Button>
          </div>
        </div>
      </div>

      <div
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <div className="relative flex-1 max-w-sm">
          <SearchIcon className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none opacity-60" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by action or vault ID..."
            aria-label="Filter account activity"
            className="w-full pl-9 pr-3 min-h-[44px] radius-token border text-sm"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          />
        </div>

        <div role="group" aria-label="Filter log categories" className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'auth', label: 'Auth' },
              { id: 'vaults', label: 'Vaults' },
              { id: 'links', label: 'Links' },
            ] as const
          ).map((chip) => {
            const active = filter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(chip.id)}
                className="btn-transition px-3 min-h-[36px] radius-token border text-xs font-medium cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--bg-subtle)' : 'var(--bg-surface)',
                  borderColor: active ? 'var(--accent-primary)' : 'var(--border-hairline)',
                  color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div
          className="border-t border-b py-12 text-sm"
          style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
        >
          No activity recorded in this browser yet matching your filter.
        </div>
      ) : (
        <ol
          className="divide-y border radius-token"
          style={{
            borderColor: 'var(--border-hairline)',
            backgroundColor: 'var(--bg-surface)',
          }}
        >
          {filtered.map((item) => {
            const category = getAccountActivityCategory(item.action);
            return (
              <li
                key={item.id}
                className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{ACCOUNT_ACTIVITY_LABELS[item.action]}</span>
                    <Badge variant={item.action === 'vault_deleted' ? 'warning' : 'default'}>
                      {category}
                    </Badge>
                  </div>
                  {(item.vaultId || item.detail) && (
                    <p
                      className="text-xs font-mono-tabular truncate"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {item.vaultId && (
                        <button
                          type="button"
                          onClick={() => onNavigate(`/v/${encodeURIComponent(item.vaultId!)}`)}
                          className="underline hover:opacity-80 cursor-pointer"
                        >
                          <TextDecode text={item.vaultId} durationMs={320} />
                        </button>
                      )}
                      {item.vaultId && item.detail ? ' · ' : ''}
                      {item.detail}
                    </p>
                  )}
                </div>
                <time
                  dateTime={item.at}
                  className="text-xs font-mono-tabular whitespace-nowrap shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {formatExactDateTime(item.at)}
                </time>
              </li>
            );
          })}
        </ol>
      )}

      <ConfirmModal
        open={clearOpen}
        onClose={() => setClearOpen(false)}
        onConfirm={handleConfirmClear}
        title="Clear local activity log?"
        description="This removes activity events stored in this browser only. Your encrypted vaults are not affected."
        confirmLabel="Clear Logs"
        destructive
      />
    </div>
  );
}
