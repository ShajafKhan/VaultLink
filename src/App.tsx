import { lazy, type ReactNode, type RefObject, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { ThemeAnimationType, useModeAnimation } from 'react-theme-switch-animation';
import { getAuthSession } from './api/client';
import { shouldInterceptLink } from './components/Breadcrumb';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FeedbackModal } from './components/FeedbackModal';
import { MoonIcon, SunIcon } from './components/Icons';
import { CursorFollower } from './components/ui/cursor-follower';
import { ElasticScrollWrapper } from './components/ui/elastic-scroll-wrapper';
import { Skeleton } from './components/ui/skeleton';
import { logAccountEvent } from './lib/activityLog';
import { HomePage } from './pages/HomePage';
import type { AuthProvider, AuthUser } from './shared/schemas';
import {
  type AppRoute,
  buildStructuredData,
  getRouteMeta,
  matchRoute,
  normalizePathname,
  OG_IMAGE_ALT,
  OG_IMAGE_URL,
  SITE_URL,
} from './shared/seo';

const loadCreateVaultPage = () =>
  import('./pages/CreateVaultPage').then((m) => ({ default: m.CreateVaultPage }));
const loadDashboardPage = () =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage }));
const loadAccountLogsPage = () =>
  import('./pages/AccountLogsPage').then((m) => ({ default: m.AccountLogsPage }));
const loadLoginPage = () =>
  import('./pages/AuthPages').then((m) => ({ default: m.LoginPage }));
const loadSignupPage = () =>
  import('./pages/AuthPages').then((m) => ({ default: m.SignupPage }));
const loadForgotPasswordPage = () =>
  import('./pages/AuthPages').then((m) => ({ default: m.ForgotPasswordPage }));
const loadSecurityPage = () =>
  import('./pages/SecurityPage').then((m) => ({ default: m.SecurityPage }));
const loadStatusPage = () =>
  import('./pages/StatusPage').then((m) => ({ default: m.StatusPage }));
const loadPrivacyPage = () =>
  import('./pages/LegalPages').then((m) => ({ default: m.PrivacyPage }));
const loadTermsPage = () =>
  import('./pages/LegalPages').then((m) => ({ default: m.TermsPage }));
const loadNotFoundPage = () =>
  import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage }));
const loadVaultPage = () =>
  import('./pages/VaultPage').then((m) => ({ default: m.VaultPage }));

const CreateVaultPage = lazy(loadCreateVaultPage);
const DashboardPage = lazy(loadDashboardPage);
const AccountLogsPage = lazy(loadAccountLogsPage);
const LoginPage = lazy(loadLoginPage);
const SignupPage = lazy(loadSignupPage);
const ForgotPasswordPage = lazy(loadForgotPasswordPage);
const SecurityPage = lazy(loadSecurityPage);
const StatusPage = lazy(loadStatusPage);
const PrivacyPage = lazy(loadPrivacyPage);
const TermsPage = lazy(loadTermsPage);
const NotFoundPage = lazy(loadNotFoundPage);
const VaultPage = lazy(loadVaultPage);

export function preloadRouteChunk(pathname: string): Promise<unknown> {
  const route = matchRoute(pathname);
  switch (route.page) {
    case 'new':
      return loadCreateVaultPage();
    case 'dashboard':
      return loadDashboardPage();
    case 'dashboard-logs':
      return loadAccountLogsPage();
    case 'login':
      return loadLoginPage();
    case 'signup':
      return loadSignupPage();
    case 'forgot-password':
      return loadForgotPasswordPage();
    case 'security':
      return loadSecurityPage();
    case 'status':
      return loadStatusPage();
    case 'privacy':
      return loadPrivacyPage();
    case 'terms':
      return loadTermsPage();
    case 'notfound':
      return loadNotFoundPage();
    case 'vault':
      return loadVaultPage();
    case 'home':
      return Promise.resolve();
  }
}

export type Theme = 'dark' | 'light';

function readInitialTheme(): Theme {
  if (typeof document === 'undefined') return 'dark';
  const attr = document.documentElement.getAttribute('data-theme');
  return attr === 'light' ? 'light' : 'dark';
}

function applyTheme(theme: Theme) {
  if (typeof document === 'undefined') return;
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

function setOrCreateMetaTag(attr: 'name' | 'property', key: string, content: string) {
  let el = document.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function syncCanonicalTag(canonicalUrl: string | null) {
  const existing = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonicalUrl) {
    existing?.remove();
    return;
  }
  if (existing) {
    existing.setAttribute('href', canonicalUrl);
  } else {
    const link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    link.setAttribute('href', canonicalUrl);
    document.head.appendChild(link);
  }
}

function syncStructuredData(route: AppRoute) {
  const id = 'vaultlink-ld-json';
  const data = buildStructuredData(route);
  const graph = Array.isArray(data['@graph']) ? data['@graph'] : [];
  let script = document.getElementById(id) as HTMLScriptElement | null;
  if (graph.length === 0) {
    script?.remove();
    return;
  }
  if (!script) {
    script = document.createElement('script');
    script.id = id;
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(data);
}

function updateHeadMeta(route: AppRoute) {
  if (typeof document === 'undefined') return;
  const meta = getRouteMeta(route);
  const canonicalUrl = meta.canonicalPath ? `${SITE_URL}${meta.canonicalPath}` : null;
  const ogUrl = `${SITE_URL}${meta.ogPath}`;

  document.title = meta.title;
  setOrCreateMetaTag('name', 'description', meta.description);
  setOrCreateMetaTag('name', 'robots', meta.robots);
  setOrCreateMetaTag('property', 'og:title', meta.title);
  setOrCreateMetaTag('property', 'og:description', meta.description);
  setOrCreateMetaTag('property', 'og:url', ogUrl);
  setOrCreateMetaTag('property', 'og:image', OG_IMAGE_URL);
  setOrCreateMetaTag('property', 'og:image:alt', OG_IMAGE_ALT);
  setOrCreateMetaTag('name', 'twitter:title', meta.title);
  setOrCreateMetaTag('name', 'twitter:description', meta.description);
  setOrCreateMetaTag('name', 'twitter:image', OG_IMAGE_URL);
  setOrCreateMetaTag('name', 'twitter:image:alt', OG_IMAGE_ALT);
  syncCanonicalTag(canonicalUrl);
  syncStructuredData(route);
}

export interface NavigateOptions {
  replace?: boolean;
}

export interface AppShellProps {
  route: AppRoute;
  theme: Theme;
  isSignedIn?: boolean;
  themeToggleRef?: RefObject<HTMLButtonElement | null>;
  onNavigate: (path: string, options?: NavigateOptions) => void;
  onToggleTheme: () => void;
  children: ReactNode;
}

export function AppShell({
  route,
  theme,
  isSignedIn = false,
  themeToggleRef,
  onNavigate,
  onToggleTheme,
  children,
}: AppShellProps) {
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  return (
    <ErrorBoundary>
      {route.page === 'home' && <CursorFollower />}
      <div
        className="min-h-screen flex flex-col overflow-x-clip"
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
          <div className="max-w-[1160px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
            <a
              href="/"
              onClick={(e) => {
                if (!shouldInterceptLink(e)) return;
                e.preventDefault();
                onNavigate('/');
              }}
              aria-current={route.page === 'home' ? 'page' : undefined}
              className="btn-transition inline-flex items-center gap-2 text-base font-semibold tracking-tight whitespace-nowrap shrink-0 min-h-[44px]"
              style={{ color: 'var(--text-primary)' }}
            >
              <span>VaultLink</span>
            </a>

            <nav
              aria-label="Primary navigation"
              className="flex items-center gap-4 sm:gap-8 text-sm"
            >
              <a
                href="/new"
                onClick={(e) => {
                  if (!shouldInterceptLink(e)) return;
                  e.preventDefault();
                  onNavigate('/new');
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
                href={isSignedIn ? '/dashboard' : '/login'}
                onClick={(e) => {
                  if (!shouldInterceptLink(e)) return;
                  e.preventDefault();
                  onNavigate(isSignedIn ? '/dashboard' : '/login');
                }}
                aria-current={
                  route.page === 'dashboard' ||
                  route.page === 'dashboard-logs' ||
                  route.page === 'login' ||
                  route.page === 'signup'
                    ? 'page'
                    : undefined
                }
                className={`btn-transition whitespace-nowrap shrink-0 min-h-[44px] inline-flex items-center ${
                  route.page === 'dashboard' ||
                  route.page === 'dashboard-logs' ||
                  route.page === 'login' ||
                  route.page === 'signup'
                    ? 'nav-link-active font-medium'
                    : 'hover:underline'
                }`}
                style={{
                  color:
                    route.page === 'dashboard' ||
                    route.page === 'dashboard-logs' ||
                    route.page === 'login' ||
                    route.page === 'signup'
                      ? 'var(--text-primary)'
                      : 'var(--text-secondary)',
                }}
              >
                {isSignedIn ? 'Dashboard' : 'Sign up / Log in'}
              </a>
            </nav>

            <div className="flex items-center shrink-0">
              <button
                ref={themeToggleRef}
                type="button"
                onClick={onToggleTheme}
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

        <ElasticScrollWrapper className="flex-1 flex flex-col">
          <main id="main-content" className="flex-1 w-full max-w-[1160px] mx-auto px-4 sm:px-8 py-12 sm:py-16">
            {children}
          </main>
        </ElasticScrollWrapper>

        <footer
            className="border-t"
            style={{
              borderColor: 'var(--border-hairline)',
              paddingBottom: 'env(safe-area-inset-bottom)',
            }}
          >
            <div
              className="max-w-[1160px] mx-auto px-4 sm:px-8 py-7 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs"
              style={{ color: 'var(--text-muted)' }}
            >
              <span>VaultLink · Client-side AES-256-GCM encryption</span>
              <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-x-5 gap-y-1">
                <a
                  href="/"
                  onClick={(e) => {
                    if (!shouldInterceptLink(e)) return;
                    e.preventDefault();
                    onNavigate('/');
                  }}
                  className="hover:underline min-h-[44px] inline-flex items-center whitespace-nowrap"
                >
                  Overview
                </a>
                <a
                  href="/new"
                  onClick={(e) => {
                    if (!shouldInterceptLink(e)) return;
                    e.preventDefault();
                    onNavigate('/new');
                  }}
                  className="hover:underline min-h-[44px] inline-flex items-center whitespace-nowrap"
                >
                  New Vault
                </a>
                <a
                  href="/security"
                  onClick={(e) => {
                    if (!shouldInterceptLink(e)) return;
                    e.preventDefault();
                    onNavigate('/security');
                  }}
                  className="hover:underline min-h-[44px] inline-flex items-center whitespace-nowrap"
                >
                  Security
                </a>
                <a
                  href="/status"
                  onClick={(e) => {
                    if (!shouldInterceptLink(e)) return;
                    e.preventDefault();
                    onNavigate('/status');
                  }}
                  className="hover:underline min-h-[44px] inline-flex items-center whitespace-nowrap"
                >
                  Status
                </a>
                <a
                  href="/privacy"
                  onClick={(e) => {
                    if (!shouldInterceptLink(e)) return;
                    e.preventDefault();
                    onNavigate('/privacy');
                  }}
                  className="hover:underline min-h-[44px] inline-flex items-center whitespace-nowrap"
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
                  className="hover:underline min-h-[44px] inline-flex items-center whitespace-nowrap"
                >
                  Terms of Service
                </a>
                <button
                  type="button"
                  onClick={() => setFeedbackOpen(true)}
                  className="hover:underline min-h-[44px] inline-flex items-center whitespace-nowrap cursor-pointer"
                >
                  Feedback &amp; Ideas
                </button>
                <a
                  href="/llms.txt"
                  className="hover:underline min-h-[44px] inline-flex items-center whitespace-nowrap"
                >
                  llms.txt
                </a>
              </nav>
            </div>
          </footer>
      </div>
      <FeedbackModal open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
    </ErrorBoundary>
  );
}

export interface AppProps {
  initialPath?: string;
}

export function App({ initialPath }: AppProps = {}) {
  const [pathname, setPathname] = useState(() => {
    if (initialPath !== undefined) {
      return normalizePathname(initialPath);
    }
    if (typeof window === 'undefined') {
      return '/';
    }
    const raw = window.location.pathname;
    const normalized = normalizePathname(raw);
    if (normalized !== raw) {
      window.history.replaceState(null, '', `${normalized}${window.location.search}${window.location.hash}`);
    }
    return normalized;
  });
  const [theme, setTheme] = useState<Theme>('dark');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authProviders, setAuthProviders] = useState<AuthProvider[]>([]);
  const [authChecked, setAuthChecked] = useState(false);

  const route = matchRoute(pathname);

  useEffect(() => {
    setTheme(readInitialTheme());
  }, []);

  useEffect(() => {
    let active = true;
    getAuthSession()
      .then((res) => {
        if (!active) return;
        setUser(res.authenticated ? res.user : null);
        setAuthProviders(res.authenticated ? (res.providers ?? []) : []);
      })
      .catch(() => {
        if (!active) return;
        setUser(null);
        setAuthProviders([]);
      })
      .finally(() => {
        if (active) setAuthChecked(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const raw = window.location.pathname;
      const normalized = normalizePathname(raw);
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

  const navigate = useCallback((nextPath: string, options?: NavigateOptions) => {
    const target = normalizePathname(nextPath);
    if (typeof window === 'undefined') return;
    const isSamePath = window.location.pathname === target;
    if (isSamePath && !window.location.search && !window.location.hash) return;
    if (options?.replace || isSamePath) {
      window.history.replaceState(null, '', target);
    } else {
      window.history.pushState(null, '', target);
    }
    setPathname(target);
    if (!isSamePath) {
      window.scrollTo({ top: 0 });
    }
  }, []);

  const handleAuthChange = useCallback(
    (nextUser: AuthUser | null, nextProviders?: AuthProvider[]) => {
      setUser((prev) => {
        if (nextUser && prev?.id !== nextUser.id) {
          logAccountEvent({ action: 'account_login', userId: nextUser.id });
        }
        return nextUser;
      });
      if (!nextUser) {
        setAuthProviders([]);
      } else if (nextProviders) {
        setAuthProviders(nextProviders);
      }
    },
    []
  );

  const { ref: themeToggleRef, toggleSwitchTheme } = useModeAnimation({
    animationType: ThemeAnimationType.BLUR_CIRCLE,
    duration: 750,
    easing: 'ease-in-out',
    globalClassName: 'dark',
    isDarkMode: theme === 'dark',
    onDarkModeChange: (isDark) => {
      const next: Theme = isDark ? 'dark' : 'light';
      setTheme(next);
      applyTheme(next);
    },
  });

  const themeBusyRef = useRef(false);

  function toggleTheme() {
    if (themeBusyRef.current) return;
    themeBusyRef.current = true;
    void toggleSwitchTheme().finally(() => {
      window.setTimeout(() => {
        themeBusyRef.current = false;
      }, 220);
    });
  }

  const suspenseFallback =
    route.page === 'login' || route.page === 'signup' ? (
      <div className="max-w-[440px] mx-auto space-y-5 py-2 sm:py-6" aria-busy="true">
        <p role="status" className="sr-only">
          Loading page...
        </p>
        <div
          className="border rounded-[12px] overflow-hidden"
          style={{
            borderColor: 'var(--border-hairline)',
            backgroundColor: 'var(--bg-surface)',
          }}
        >
          <div className="px-6 sm:px-8 pt-7 pb-7 space-y-6">
            <div className="flex flex-col items-center space-y-3">
              <Skeleton className="h-[54px] w-[212px]" />
              <Skeleton className="h-4 w-64 max-w-full" />
            </div>
            <div className="space-y-4">
              <div className="space-y-2">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-11 w-full" />
              </div>
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-4 w-10 mx-auto" />
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
            </div>
          </div>
          <div
            className="border-t px-6 py-4"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-hairline)',
            }}
          >
            <Skeleton className="h-4 w-48 mx-auto" />
          </div>
        </div>
      </div>
    ) : route.page === 'dashboard' ? (
      <div className="space-y-6" aria-busy="true">
        <p role="status" className="sr-only">
          Loading page...
        </p>
        <div className="space-y-2.5">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-8 w-44" />
        </div>
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    ) : (
      <div className="max-w-[520px] space-y-5" aria-busy="true">
        <p role="status" className="sr-only">
          Loading page...
        </p>
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
        <Skeleton className="h-11 w-40" />
      </div>
    );

  return (
    <AppShell
      route={route}
      theme={theme}
      isSignedIn={user !== null}
      themeToggleRef={themeToggleRef}
      onNavigate={navigate}
      onToggleTheme={toggleTheme}
    >
      {route.page === 'home' ? (
        <HomePage onNavigate={navigate} />
      ) : (
        <Suspense fallback={suspenseFallback}>
          {route.page === 'new' && (
            <CreateVaultPage isSignedIn={user !== null} onNavigate={navigate} />
          )}
          {route.page === 'vault' && (
            <VaultPage
              vaultId={route.vaultId}
              initialSubView={route.subView ?? 'files'}
              onNavigate={navigate}
            />
          )}
          {route.page === 'dashboard' && (
            <DashboardPage
              user={user}
              providers={authProviders}
              authChecked={authChecked}
              onAuthChange={handleAuthChange}
              onNavigate={navigate}
            />
          )}
          {route.page === 'dashboard-logs' && (
            <AccountLogsPage
              user={user}
              authChecked={authChecked}
              onNavigate={navigate}
            />
          )}
          {route.page === 'login' && (
            <LoginPage user={user} onAuthChange={handleAuthChange} onNavigate={navigate} />
          )}
          {route.page === 'signup' && (
            <SignupPage user={user} onAuthChange={handleAuthChange} onNavigate={navigate} />
          )}
          {route.page === 'forgot-password' && <ForgotPasswordPage onNavigate={navigate} />}
          {route.page === 'security' && <SecurityPage onNavigate={navigate} />}
          {route.page === 'status' && <StatusPage onNavigate={navigate} />}
          {route.page === 'privacy' && <PrivacyPage onNavigate={navigate} />}
          {route.page === 'terms' && <TermsPage onNavigate={navigate} />}
          {route.page === 'notfound' && <NotFoundPage onNavigate={navigate} />}
        </Suspense>
      )}
    </AppShell>
  );
}
