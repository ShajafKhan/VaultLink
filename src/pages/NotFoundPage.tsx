import { Button } from '../components/ui/button';

interface NotFoundPageProps {
  onNavigate: (path: string) => void;
}

export function NotFoundPage({ onNavigate }: NotFoundPageProps) {
  return (
    <div className="max-w-[520px] space-y-4 handoff-in">
      <p className="font-mono-tabular text-xs" style={{ color: 'var(--text-muted)' }}>
        404
      </p>
      <h1 className="text-2xl sm:text-3xl font-semibold">Page not found</h1>
      <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
        The requested address does not match any active page or vault.
      </p>
      <div className="pt-2">
        <Button onClick={() => onNavigate('/new')}>
          Return to VaultLink
        </Button>
      </div>
    </div>
  );
}
