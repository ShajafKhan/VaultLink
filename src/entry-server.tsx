import { renderToString } from 'react-dom/server';
import { AppShell } from './App';
import { AccountLogsPage } from './pages/AccountLogsPage';
import { LoginPage, SignupPage, ForgotPasswordPage } from './pages/AuthPages';
import { CreateVaultPage } from './pages/CreateVaultPage';
import { DashboardPage } from './pages/DashboardPage';
import { HomePage } from './pages/HomePage';
import { PrivacyPage, TermsPage } from './pages/LegalPages';
import { NotFoundPage } from './pages/NotFoundPage';
import { SecurityPage } from './pages/SecurityPage';
import { StatusPage } from './pages/StatusPage';
import {
  buildStructuredData,
  getRouteMeta,
  matchRoute,
  OG_IMAGE_ALT,
  OG_IMAGE_URL,
  SITE_URL,
} from './shared/seo';

export interface PrerenderResult {
  html: string;
  title: string;
  description: string;
  robots: string;
  canonicalUrl: string | null;
  ogUrl: string;
  ogImage: string;
  ogImageAlt: string;
  jsonLd: string | null;
}

const noop = () => undefined;

export function renderRoute(pathname: string): PrerenderResult {
  const route = matchRoute(pathname);
  const meta = getRouteMeta(route);
  const ld = buildStructuredData(route);
  const graph = Array.isArray(ld['@graph']) ? ld['@graph'] : [];

  let pageNode;
  switch (route.page) {
    case 'home':
      pageNode = <HomePage onNavigate={noop} />;
      break;
    case 'new':
      pageNode = <CreateVaultPage onNavigate={noop} />;
      break;
    case 'dashboard':
      pageNode = <DashboardPage onNavigate={noop} />;
      break;
    case 'dashboard-logs':
      pageNode = <AccountLogsPage onNavigate={noop} />;
      break;
    case 'login':
      pageNode = <LoginPage onNavigate={noop} />;
      break;
    case 'signup':
      pageNode = <SignupPage onNavigate={noop} />;
      break;
    case 'forgot-password':
      pageNode = <ForgotPasswordPage onNavigate={noop} />;
      break;
    case 'security':
      pageNode = <SecurityPage onNavigate={noop} />;
      break;
    case 'status':
      pageNode = <StatusPage onNavigate={noop} />;
      break;
    case 'privacy':
      pageNode = <PrivacyPage onNavigate={noop} />;
      break;
    case 'terms':
      pageNode = <TermsPage onNavigate={noop} />;
      break;
    default:
      pageNode = <NotFoundPage onNavigate={noop} />;
      break;
  }

  const html = renderToString(
    <AppShell route={route} theme="dark" onNavigate={noop} onToggleTheme={noop}>
      {pageNode}
    </AppShell>
  );

  return {
    html,
    title: meta.title,
    description: meta.description,
    robots: meta.robots,
    canonicalUrl: meta.canonicalPath ? `${SITE_URL}${meta.canonicalPath}` : null,
    ogUrl: `${SITE_URL}${meta.ogPath}`,
    ogImage: OG_IMAGE_URL,
    ogImageAlt: OG_IMAGE_ALT,
    jsonLd: graph.length > 0 ? JSON.stringify(ld) : null,
  };
}
