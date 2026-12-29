import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FolderLockIcon, MoonIcon, SunIcon } from './components/Icons';
import { ElasticScrollWrapper } from './components/ui/elastic-scroll-wrapper';
import { Skeleton } from './components/ui/skeleton';
import { HomePage } from './pages/HomePage';

const CreateVaultPage = lazy(() =>
  import('./pages/CreateVaultPage').then((m) => ({ default: m.CreateVaultPage }))
);
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const PrivacyPage = lazy(() =>
  import('./pages/LegalPages').then((m) => ({ default: m.PrivacyPage }))
);
const TermsPage = lazy(() =>
  import('./pages/LegalPages').then((m) => ({ default: m.TermsPage }))
);
const NotFoundPage = lazy(() =>
  import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage }))
);
const VaultPage = lazy(() =>
  import('./pages/VaultPage').then((m) => ({ default: m.VaultPage }))
);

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
  | { page: 'new' }
  | { page: 'vault'; vaultId: string }
  | { page: 'dashboard' }
  | { page: 'privacy' }
  | { page: 'terms' }
  | { page: 'notfound' } {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  const lower = normalized.toLowerCase();
  if (lower === '/') return { page: 'home' };
  if (lower === '/new') return { page: 'new' };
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

function setMetaTag(selector: string, attribute: string, value: string) {
  const el = document.querySelector<HTMLElement>(selector);
  if (el) {
    el.setAttribute(attribute, value);
  }
}

function updateHeadMeta(route: ReturnType<typeof matchRoute>) {
  const meta: Record<typeof route.page, { title: string; description: string; path: string }> = {
    home: {
      title: 'VaultLink | Zero-Knowledge Encrypted Folders',
      description:
        'Create passphrase-encrypted cloud folders directly in your browser. Files, filenames, and metadata are encrypted with AES-256-GCM before upload.',
      path: '/',
    },
    new: {
      title: 'New Vault | VaultLink',
      description:
        'Upload and encrypt files locally with AES-256-GCM before sending them to a shareable VaultLink folder.',
      path: '/new',
    },
    vault: {
      title: 'Vault | VaultLink',
      description: 'Decrypt and manage an end-to-end encrypted VaultLink folder locally in your browser.',
      path: route.page === 'vault' ? `/v/${encodeURIComponent(route.vaultId)}` : '/',
    },
    dashboard: {
      title: 'Dashboard | VaultLink',
      description: 'Manage your VaultLink encrypted folder session and account status.',
      path: '/dashboard',
    },
    privacy: {
      title: 'Privacy Policy | VaultLink',
      description: 'How VaultLink handles zero-knowledge client-side encryption, metadata, and expiration.',
      path: '/privacy',
    },
    terms: {
      title: 'Terms of Service | VaultLink',
      description: 'Terms of service, storage limits, and abuse reporting policy for VaultLink.',
      path: '/terms',
    },
    notfound: {
      title: 'Not Found | VaultLink',
      description: 'The requested page or encrypted vault could not be found.',
      path: '/',
    },
  };
  const entry = meta[route.page];
  const canonicalUrl = `https://vaultlink-app.pages.dev${entry.path}`;
  document.title = entry.title;
  setMetaTag('meta[name="description"]', 'content', entry.description);
  setMetaTag('meta[property="og:title"]', 'content', entry.title);
  setMetaTag('meta[property="og:description"]', 'content', entry.description);
  setMetaTag('meta[property="og:url"]', 'content', canonicalUrl);
  setMetaTag('meta[name="twitter:title"]', 'content', entry.title);
  setMetaTag('meta[name="twitter:description"]', 'content', entry.description);
  setMetaTag('link[rel="canonical"]', 'href', canonicalUrl);
}

function normalizePath(raw: string): string {
  const trimmed = raw.replace(/\/+$/, '') || '/';
  if (trimmed.toLowerCase() === '/new') {
    return '/new';
  }
  return raw;
}

export function App() {
  const [pathname, setPathname] = useState(() => {
    const raw = window.location.pathname;
    const normalized = normalizePath(raw);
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
      const normalized = normalizePath(raw);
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
    const target = normalizePath(nextPath);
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
            <div className="max-w-[1040px] mx-auto px-6 h-16 flex items-center justify-between gap-4 sm:gap-6">
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/');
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
                className="flex items-center gap-4 sm:gap-6 text-sm"
              >
                <a
                  href="/"
                  onClick={(e) => {
                    e.preventDefault();
                    navigate('/');
                  }}
                  aria-current={route.page === 'home' ? 'page' : undefined}
                  className={`btn-transition whitespace-nowrap shrink-0 min-h-[44px] inline-flex items-center ${
                    route.page === 'home' ? 'nav-link-active font-medium' : 'hover:underline'
                  }`}
                  style={{
                    color: route.page === 'home' ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  Home
                </a>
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
            {route.page === 'home' ? (
              <HomePage onNavigate={navigate} />
            ) : (
              <Suspense
                fallback={
                  <div className="max-w-[520px] space-y-5" aria-busy="true">
                    <p role="status" className="sr-only">
                      Loading page...
                    </p>
                    <Skeleton className="h-8 w-56" />
                    <Skeleton className="h-4 w-80 max-w-full" />
                    <Skeleton className="h-11 w-40" />
                  </div>
                }
              >
                {route.page === 'new' && <CreateVaultPage onNavigate={navigate} />}
                {route.page === 'vault' && <VaultPage vaultId={route.vaultId} onNavigate={navigate} />}
                {route.page === 'dashboard' && <DashboardPage onNavigate={navigate} />}
                {route.page === 'privacy' && <PrivacyPage />}
                {route.page === 'terms' && <TermsPage />}
                {route.page === 'notfound' && <NotFoundPage onNavigate={navigate} />}
              </Suspense>
            )}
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
