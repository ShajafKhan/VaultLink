import { useCallback, useEffect, useState } from 'react';
import { ApiError, getHealthStatus, type HealthStatusResponse } from '../api/client';
import { Breadcrumb, shouldInterceptLink } from '../components/Breadcrumb';
import { RefreshIcon } from '../components/Icons';
import { Button } from '../components/ui/button';
import { getRouteMeta } from '../shared/seo';

interface StatusPageProps {
  onNavigate?: (path: string) => void;
}

type CheckState =
  | { kind: 'loading' }
  | { kind: 'ok'; data: HealthStatusResponse; checkedAt: string; latencyMs: number }
  | { kind: 'error'; message: string; checkedAt: string };

function serviceLabel(value: string | undefined): { text: string; ok: boolean } {
  if (value === 'ok') return { text: 'Operational', ok: true };
  if (!value) return { text: 'Not reported', ok: false };
  return { text: value, ok: false };
}

export function StatusPage({ onNavigate = () => undefined }: StatusPageProps) {
  const { breadcrumbs } = getRouteMeta({ page: 'status' });
  const [state, setState] = useState<CheckState>({ kind: 'loading' });

  const runCheck = useCallback(async () => {
    setState({ kind: 'loading' });
    const started = performance.now();
    try {
      const data = await getHealthStatus();
      const latencyMs = Math.max(1, Math.round(performance.now() - started));
      setState({
        kind: 'ok',
        data,
        checkedAt: new Date().toISOString(),
        latencyMs,
      });
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : 'Unable to reach the API health endpoint from your browser.';
      setState({
        kind: 'error',
        message,
        checkedAt: new Date().toISOString(),
      });
    }
  }, []);

  useEffect(() => {
    void runCheck();
  }, [runCheck]);

  const apiOk = state.kind === 'ok' && state.data.status === 'ok';
  const d1 = state.kind === 'ok' ? serviceLabel(state.data.d1) : null;
  const r2 = state.kind === 'ok' ? serviceLabel(state.data.r2) : null;

  return (
    <article className="max-w-[64ch] space-y-6 handoff-in">
      <Breadcrumb items={breadcrumbs} onNavigate={onNavigate} />

      <header className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl sm:text-3xl font-semibold">System Status</h1>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void runCheck()}
            disabled={state.kind === 'loading'}
            className="min-h-[44px]"
          >
            <RefreshIcon className="w-3.5 h-3.5" />
            {state.kind === 'loading' ? 'Checking...' : 'Refresh'}
          </Button>
        </div>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          Live readiness check queried directly from your browser against the VaultLink Worker{' '}
          <code className="font-mono-tabular text-xs">GET /health</code> endpoint.
        </p>
      </header>

      <section
        aria-live="polite"
        className="border-t border-b divide-y"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <div className="py-3.5 flex items-center justify-between gap-4 text-sm">
          <div>
            <p className="font-medium" style={{ color: 'var(--text-primary)' }}>
              Worker API
            </p>
            <p className="text-xs font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
              GET /health
            </p>
          </div>
          <span
            className="text-xs font-medium font-mono-tabular"
            style={{
              color:
                state.kind === 'loading'
                  ? 'var(--text-muted)'
                  : apiOk
                    ? 'var(--status-success)'
                    : 'var(--status-danger)',
            }}
          >
            {state.kind === 'loading'
              ? 'Checking...'
              : state.kind === 'ok'
                ? apiOk
                  ? `Operational (${state.latencyMs} ms)`
                  : state.data.status
                : 'Unreachable'}
          </span>
        </div>

        <div className="py-3.5 flex items-center justify-between gap-4 text-sm">
          <div>
            <p className="font-medium" style={{ color: 'var(--text-primary)' }}>
              Metadata Database (Cloudflare D1)
            </p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Opaque vault metadata, salts, edit token hashes, and expiry timestamps
            </p>
          </div>
          <span
            className="text-xs font-medium font-mono-tabular shrink-0"
            style={{
              color:
                state.kind === 'loading'
                  ? 'var(--text-muted)'
                  : d1?.ok
                    ? 'var(--status-success)'
                    : 'var(--status-danger)',
            }}
          >
            {state.kind === 'loading' ? 'Checking...' : d1 ? d1.text : 'Unknown'}
          </span>
        </div>

        <div className="py-3.5 flex items-center justify-between gap-4 text-sm">
          <div>
            <p className="font-medium" style={{ color: 'var(--text-primary)' }}>
              Encrypted Blob Storage (Cloudflare R2)
            </p>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              AES-256-GCM encrypted file blobs and manifests
            </p>
          </div>
          <span
            className="text-xs font-medium font-mono-tabular shrink-0"
            style={{
              color:
                state.kind === 'loading'
                  ? 'var(--text-muted)'
                  : r2?.ok
                    ? 'var(--status-success)'
                    : 'var(--status-danger)',
            }}
          >
            {state.kind === 'loading' ? 'Checking...' : r2 ? r2.text : 'Unknown'}
          </span>
        </div>
      </section>

      {state.kind === 'error' && (
        <p className="text-xs" role="alert" style={{ color: 'var(--status-danger)' }}>
          {state.message}
        </p>
      )}

      {state.kind !== 'loading' && (
        <p className="text-xs font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
          Last checked: {state.checkedAt}
        </p>
      )}

      <section className="space-y-2 pt-2 text-sm" style={{ color: 'var(--text-secondary)' }}>
        <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
          Scheduled cleanup & availability note
        </h2>
        <p>
          A daily Cloudflare Cron Trigger is configured at{' '}
          <span className="font-mono-tabular">03:00 UTC</span> to purge expired vaults and
          orphaned pending blobs. VaultLink is an indie open-source project provided as-is with
          no published uptime SLA or historical uptime percentage.
        </p>
      </section>

      <nav
        aria-label="Related links"
        className="pt-4 border-t flex flex-wrap items-center gap-x-5 gap-y-2 text-xs"
        style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
      >
        <a
          href="/security"
          onClick={(e) => {
            if (!shouldInterceptLink(e)) return;
            e.preventDefault();
            onNavigate('/security');
          }}
          className="underline hover:text-[var(--text-primary)] inline-flex items-center min-h-[44px] -my-2.5"
        >
          Security Architecture
        </a>
        <a
          href="/privacy"
          onClick={(e) => {
            if (!shouldInterceptLink(e)) return;
            e.preventDefault();
            onNavigate('/privacy');
          }}
          className="underline hover:text-[var(--text-primary)] inline-flex items-center min-h-[44px] -my-2.5"
        >
          Privacy Policy
        </a>
        <a
          href="/"
          onClick={(e) => {
            if (!shouldInterceptLink(e)) return;
            e.preventDefault();
            onNavigate('/');
          }}
          className="underline hover:text-[var(--text-primary)] inline-flex items-center min-h-[44px] -my-2.5"
        >
          Back to overview
        </a>
      </nav>
    </article>
  );
}
