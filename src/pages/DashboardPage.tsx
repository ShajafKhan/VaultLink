interface DashboardPageProps {
  onNavigate: (path: string) => void;
}

export function DashboardPage({ onNavigate }: DashboardPageProps) {
  return (
    <div className="max-w-[640px] space-y-6">
      <h1 className="text-2xl sm:text-3xl font-semibold">Dashboard</h1>
      <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
        Optional account sign-in lets you keep track of vault links you created while signed in. Google OAuth is not configured in this environment, so accounts are currently disabled.
      </p>
      <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
        VaultLink does not store your passphrases or filenames. You can create and open encrypted vaults directly without signing in.
      </p>
      <div className="pt-2">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="btn-transition px-4 min-h-[44px] radius-token text-sm font-medium"
          style={{
            backgroundColor: 'var(--accent-primary)',
            color: 'var(--accent-fg)',
          }}
        >
          Create a Vault
        </button>
      </div>
    </div>
  );
}
