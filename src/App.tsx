import { useCallback, useEffect, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MoonIcon, SunIcon } from './components/Icons';
import { CreateVaultPage } from './pages/CreateVaultPage';
import { DashboardPage } from './pages/DashboardPage';
import { PrivacyPage, TermsPage } from './pages/LegalPages';
import { NotFoundPage } from './pages/NotFoundPage';
import { VaultPage } from './pages/VaultPage';

type Theme = 'dark' | 'light';

function readInitialTheme(): Theme {
  const attr = document.documentElement.getAttribute('data-theme');
  return attr === 'light' ? 'light' : 'dark';
}

function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  try {
    localStorage.setItem('vaultlink-theme', theme);
  } catch {
    // ignore storage errors
  }
}

function matchRoute(pathname: string):
  | { page: 'home' }
  | { page: 'vault'; vaultId: string }
  | { page: 'dashboard' }
  | { page: 'privacy' }
  | { page: 'terms' }
  | { page: 'notfound' } {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  if (normalized === '/') return { page: 'home' };
  if (normalized === '/dashboard') return { page: 'dashboard' };
  if (normalized === '/privacy') return { page: 'privacy' };
  if (normalized === '/terms') return { page: 'terms' };
  const vaultMatch = normalized.match(/^\/v\/([^/]+)$/);
  if (vaultMatch) {
    try {
      return { page: 'vault', vaultId: decodeURIComponent(vaultMatch[1]) };
    } catch {
      return { page: 'notfound' };
    }
  }
  return { page: 'notfound' };
}

function updateHeadMeta(route: ReturnType<typeof matchRoute>) {
  const titles: Record<typeof route.page, string> = {
    home: 'VaultLink | Zero-Knowledge Encrypted Folders',
    vault: 'Vault | VaultLink',
    dashboard: 'Dashboard | VaultLink',
    privacy: 'Privacy Policy | VaultLink',
    terms: 'Terms of Service | VaultLink',
    notfound: 'Not Found | VaultLink',
  };
  document.title = titles[route.page];
}

export function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const [theme, setTheme] = useState<Theme>(readInitialTheme);

  const route = matchRoute(pathname);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    updateHeadMeta(matchRoute(pathname));
  }, [pathname]);

  const navigate = useCallback((nextPath: string) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState(null, '', nextPath);
      setPathname(nextPath);
      window.scrollTo({ top: 0 });
    }
  }, []);

  function toggleTheme() {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    applyTheme(next);
  }

  return (
    <ErrorBoundary>
      <div
        className="min-h-screen flex flex-col"
        style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
      >
        <a href="#main-content" className="skip-link">
          Skip to content
        </a>

        <header
          className="border-b"
          style={{
            borderColor: 'var(--border-hairline)',
            paddingTop: 'env(safe-area-inset-top)',
          }}
        >
          <div className="max-w-[1040px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                navigate('/');
              }}
              className="text-base font-semibold tracking-tight whitespace-nowrap shrink-0 min-h-[44px] inline-flex items-center"
              style={{ color: 'var(--text-primary)' }}
            >
              VaultLink
            </a>

            <nav
              aria-label="Primary navigation"
              className="flex items-center gap-6 text-sm"
            >
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/');
                }}
                className="whitespace-nowrap shrink-0 hover:underline min-h-[44px] inline-flex items-center"
                style={{
                  color: route.page === 'home' ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                New Vault
              </a>
              <a
                href="/dashboard"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/dashboard');
                }}
                className="whitespace-nowrap shrink-0 hover:underline min-h-[44px] inline-flex items-center"
                style={{
                  color:
                    route.page === 'dashboard' ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                Dashboard
              </a>
            </nav>

            <div className="flex items-center shrink-0">
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                className="btn-transition inline-flex items-center justify-center min-w-[44px] min-h-[44px] radius-token border hover:bg-[var(--bg-subtle)]"
                style={{
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                {theme === 'dark' ? <SunIcon className="w-4 h-4" /> : <MoonIcon className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </header>

        <main id="main-content" className="flex-1 w-full max-w-[1040px] mx-auto px-6 py-12 sm:py-16">
          {route.page === 'home' && <CreateVaultPage onNavigate={navigate} />}
          {route.page === 'vault' && <VaultPage vaultId={route.vaultId} onNavigate={navigate} />}
          {route.page === 'dashboard' && <DashboardPage onNavigate={navigate} />}
          {route.page === 'privacy' && <PrivacyPage />}
          {route.page === 'terms' && <TermsPage />}
          {route.page === 'notfound' && <NotFoundPage onNavigate={navigate} />}
        </main>

        <footer
          className="border-t"
          style={{
            borderColor: 'var(--border-hairline)',
            paddingBottom: 'env(safe-area-inset-bottom)',
          }}
        >
          <div
            className="max-w-[1040px] mx-auto px-6 py-6 flex flex-wrap items-center justify-between gap-4 text-xs"
            style={{ color: 'var(--text-muted)' }}
          >
            <span>VaultLink · Client-side AES-256-GCM encryption</span>
            <div className="flex items-center gap-5">
              <a
                href="/privacy"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/privacy');
                }}
                className="hover:underline min-h-[44px] inline-flex items-center whitespace-nowrap"
              >
                Privacy Policy
              </a>
              <a
                href="/terms"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/terms');
                }}
                className="hover:underline min-h-[44px] inline-flex items-center whitespace-nowrap"
              >
                Terms of Service
              </a>
            </div>
          </div>
        </footer>
      </div>
    </ErrorBoundary>
  );
}
