import { shouldInterceptLink } from '../components/Breadcrumb';
import { buttonVariants } from '../components/ui/button';

interface NotFoundPageProps {
  onNavigate: (path: string) => void;
}

export function NotFoundPage({ onNavigate }: NotFoundPageProps) {
  return (
    <div className="max-w-[560px] space-y-5 handoff-in">
      <p className="font-mono-tabular text-xs" style={{ color: 'var(--text-muted)' }}>
        404
      </p>
      <h1 className="text-2xl sm:text-3xl font-semibold">Page not found</h1>
      <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
        The requested address does not match any active page or encrypted vault. Links to expired or deleted vaults are removed permanently.
      </p>
      <div className="flex flex-wrap items-center gap-3 pt-1">
        <a
          href="/"
          onClick={(e) => {
            if (!shouldInterceptLink(e)) return;
            e.preventDefault();
            onNavigate('/');
          }}
          className={buttonVariants()}
        >
          Return to VaultLink
        </a>
        <a
          href="/new"
          onClick={(e) => {
            if (!shouldInterceptLink(e)) return;
            e.preventDefault();
            onNavigate('/new');
          }}
          className={buttonVariants({ variant: 'outline' })}
        >
          Create a Vault
        </a>
      </div>
      <nav
        aria-label="Helpful links"
        className="pt-4 border-t flex flex-wrap items-center gap-x-5 gap-y-2 text-xs"
        style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
      >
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
          href="/terms"
          onClick={(e) => {
            if (!shouldInterceptLink(e)) return;
            e.preventDefault();
            onNavigate('/terms');
          }}
          className="underline hover:text-[var(--text-primary)] inline-flex items-center min-h-[44px] -my-2.5"
        >
          Terms of Service
        </a>
      </nav>
    </div>
  );
}
