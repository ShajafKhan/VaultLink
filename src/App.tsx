import { useCallback, useEffect, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FolderLockIcon, MoonIcon, SunIcon } from './components/Icons';
import { ElasticScrollWrapper } from './components/ui/elastic-scroll-wrapper';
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
  | { page: 'new' }
  | { page: 'vault'; vaultId: string }
  | { page: 'dashboard' }
  | { page: 'privacy' }
  | { page: 'terms' }
  | { page: 'notfound' } {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  const lower = normalized.toLowerCase();
  if (lower === '/' || lower === '/new') return { page: 'new' };
  if (lower === '/dashboard') return { page: 'dashboard' };
  if (lower === '/privacy') return { page: 'privacy' };
  if (lower === '/terms') return { page: 'terms' };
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
    new: 'New Vault | VaultLink',
    vault: 'Vault | VaultLink',
    dashboard: 'Dashboard | VaultLink',
    privacy: 'Privacy Policy | VaultLink',
    terms: 'Terms of Service | VaultLink',
    notfound: 'Not Found | VaultLink',
  };
  document.title = titles[route.page];
}

function normalizeDefaultPath(raw: string): string {
  const trimmed = raw.replace(/\/+$/, '') || '/';
  if (trimmed === '/' || trimmed.toLowerCase() === '/new') {
    return '/new';
  }
  return raw;
}

export function App() {
  const [pathname, setPathname] = useState(() => {
    const raw = window.location.pathname;
    const normalized = normalizeDefaultPath(raw);
    if (normalized !== raw) {
      window.history.replaceState(null, '', `${normalized}${window.location.search}${window.location.hash}`);
    }
    return normalized;
  });
  const [theme, setTheme] = useState<Theme>(readInitialTheme);

  const route = matchRoute(pathname);

  useEffect(() => {
    const onPopState = () => {
      const raw = window.location.pathname;
      const normalized = normalizeDefaultPath(raw);
      if (normalized !== raw) {
        window.history.replaceState(null, '', `${normalized}${window.location.search}${window.location.hash}`);
      }
      setPathname(normalized);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    updateHeadMeta(matchRoute(pathname));
  }, [pathname]);

  const navigate = useCallback((nextPath: string) => {
    const target = normalizeDefaultPath(nextPath);
    if (window.location.pathname !== target) {
      window.history.pushState(null, '', target);
      setPathname(target);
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
      <ElasticScrollWrapper>
        <div
          className="min-h-screen flex flex-col"
          style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
        >
          <a href="#main-content" className="skip-link">
            Skip to content
          </a>

          <header
            className="border-b sticky top-0 z-30"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-hairline)',
              paddingTop: 'env(safe-area-inset-top)',
            }}
          >
            <div className="max-w-[1040px] mx-auto px-6 h-16 flex items-center justify-between gap-6">
              <a
                href="/new"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/new');
                }}
                className="btn-transition inline-flex items-center gap-2 text-base font-semibold tracking-tight whitespace-nowrap shrink-0"
                style={{ color: 'var(--text-primary)' }}
              >
                <span
                  className="w-7 h-7 radius-token flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: 'var(--accent-primary)',
                    color: 'var(--accent-fg)',
                  }}
                >
                  <FolderLockIcon className="w-4 h-4" />
                </span>
                <span>VaultLink</span>
              </a>

              <nav
                aria-label="Primary navigation"
                className="flex items-center gap-6 text-sm"
              >
                <a
                  href="/new"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/new');
                  }}
                  aria-current={route.page === 'new' ? 'page' : undefined}
                  className={`btn-transition whitespace-nowrap shrink-0 min-h-[44px] inline-flex items-center ${
                    route.page === 'new' ? 'nav-link-active font-medium' : 'hover:underline'
                  }`}
                  style={{
                    color: route.page === 'new' ? 'var(--text-primary)' : 'var(--text-secondary)',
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
                  aria-current={route.page === 'dashboard' ? 'page' : undefined}
                  className={`btn-transition whitespace-nowrap shrink-0 min-h-[44px] inline-flex items-center ${
                    route.page === 'dashboard' ? 'nav-link-active font-medium' : 'hover:underline'
                  }`}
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
                  className="btn-transition inline-flex items-center justify-center min-w-[44px] min-h-[44px] radius-token border hover:bg-[var(--bg-subtle)] cursor-pointer"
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

          <main id="main-content" className="flex-1 w-full max-w-[1040px] mx-auto px-6 py-10 sm:py-14">
            {route.page === 'new' && <CreateVaultPage onNavigate={navigate} />}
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
      </ElasticScrollWrapper>
    </ErrorBoundary>
  );
}
