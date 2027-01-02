import { useMemo, useState } from 'react';
import { formatExactDateTime, VAULT_ACTIVITY_LABELS } from '../lib/vaultFs';
import type { VaultActivityAction, VaultActivityEntry } from '../shared/schemas';
import { ChevronLeftIcon, DownloadIcon, HistoryIcon, SearchIcon } from './Icons';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { TextDecode } from './ui/text-motion';

type LogFilter = 'all' | 'files' | 'folders' | 'access' | 'trash';

function getActionCategory(action: VaultActivityAction): Exclude<LogFilter, 'all'> {
  switch (action) {
    case 'file_uploaded':
    case 'file_created':
    case 'file_renamed':
    case 'file_moved':
    case 'file_replaced':
      return 'files';
    case 'folder_created':
    case 'folder_renamed':
    case 'title_updated':
    case 'note_updated':
      return 'folders';
    case 'file_deleted':
    case 'file_restored':
    case 'file_purged':
    case 'trash_emptied':
      return 'trash';
    case 'vault_created':
    case 'vault_unlocked':
    case 'link_copied':
    case 'share_opened':
    case 'manifest_reloaded':
      return 'access';
  }
}

interface VaultLogsViewProps {
  vaultId: string;
  vaultName: string;
  entries: readonly VaultActivityEntry[];
  onBack: () => void;
}

export function VaultLogsView({ vaultId, vaultName, entries, onBack }: VaultLogsViewProps) {
  const [filter, setFilter] = useState<LogFilter>('all');
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((item) => {
      if (filter !== 'all' && getActionCategory(item.action) !== filter) return false;
      if (!q) return true;
      const label = VAULT_ACTIVITY_LABELS[item.action].toLowerCase();
      return (
        label.includes(q) ||
        (item.target ?? '').toLowerCase().includes(q) ||
        (item.detail ?? '').toLowerCase().includes(q)
      );
    });
  }, [entries, filter, query]);

  function handleExportJson() {
    const blob = new Blob([JSON.stringify({ vaultId, vaultName, events: entries }, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${vaultId}-activity-log.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="space-y-6 content-reveal">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={onBack}
            className="btn-transition inline-flex items-center gap-1 text-xs font-medium hover:underline min-h-[36px] cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <ChevronLeftIcon className="w-3.5 h-3.5" />
            <span>Back to vault files</span>
          </button>
          <h1 className="text-2xl sm:text-3xl font-semibold flex items-center gap-2.5">
            <HistoryIcon className="w-6 h-6 shrink-0" />
            <span>Vault Activity Log</span>
          </h1>
          <p className="text-xs font-mono-tabular" style={{ color: 'var(--text-secondary)' }}>
            {vaultName} · <TextDecode text={vaultId} /> · Encrypted inside vault manifest
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          disabled={entries.length === 0}
          onClick={handleExportJson}
        >
          <DownloadIcon className="w-4 h-4" />
          Export JSON
        </Button>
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
            placeholder="Filter activity..."
            aria-label="Filter vault activity"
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
              { id: 'access', label: 'Access' },
              { id: 'files', label: 'Files' },
              { id: 'folders', label: 'Folders' },
              { id: 'trash', label: 'Deleted' },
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
          No activity entries match your current filter.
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
            const cat = getActionCategory(item.action);
            return (
              <li
                key={item.id}
                className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{VAULT_ACTIVITY_LABELS[item.action]}</span>
                    <Badge variant={cat === 'trash' ? 'warning' : 'default'}>{cat}</Badge>
                  </div>
                  {(item.target || item.detail) && (
                    <p
                      className="text-xs font-mono-tabular truncate"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {item.target}
                      {item.target && item.detail ? ' · ' : ''}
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
    </div>
  );
}
