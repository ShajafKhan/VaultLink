import { Breadcrumb, shouldInterceptLink } from '../components/Breadcrumb';
import { buttonVariants } from '../components/ui/button';
import { getRouteMeta } from '../shared/seo';

interface DashboardPageProps {
  onNavigate: (path: string) => void;
}

export function DashboardPage({ onNavigate }: DashboardPageProps) {
  const { breadcrumbs } = getRouteMeta({ page: 'dashboard' });

  return (
    <div className="max-w-[640px] space-y-6 handoff-in">
      <Breadcrumb items={breadcrumbs} onNavigate={onNavigate} />
      <h1 className="text-2xl sm:text-3xl font-semibold">Dashboard</h1>
      <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
        Optional account sign-in lets you keep track of vault links you created while signed in. Google OAuth is not configured in this environment, so accounts are currently disabled.
      </p>
      <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
        VaultLink does not store your passphrases or filenames. You can create and open encrypted vaults directly without signing in.
      </p>
      <div className="flex flex-wrap items-center gap-3 pt-2">
        <a
          href="/new"
          onClick={(e) => {
            if (!shouldInterceptLink(e)) return;
            e.preventDefault();
            onNavigate('/new');
          }}
          className={buttonVariants()}
        >
          Create a Vault
        </a>
        <a
          href="/"
          onClick={(e) => {
            if (!shouldInterceptLink(e)) return;
            e.preventDefault();
            onNavigate('/');
          }}
          className={buttonVariants({ variant: 'outline' })}
        >
          Back to Overview
        </a>
      </div>
    </div>
  );
}
