import { describe, expect, it } from 'vitest';
import {
  buildStructuredData,
  FAQ_ITEMS,
  getRouteMeta,
  matchRoute,
  normalizePathname,
} from '../src/shared/seo';

describe('SEO routing and structured data', () => {
  it('normalizes static route casing, duplicate slashes, and trailing slashes', () => {
    expect(normalizePathname('/NEW/')).toBe('/new');
    expect(normalizePathname('/SECURITY/')).toBe('/security');
    expect(normalizePathname('/STATUS/')).toBe('/status');
    expect(normalizePathname('//Privacy///')).toBe('/privacy');
    expect(normalizePathname('/TERMS/')).toBe('/terms');
    expect(normalizePathname('/Dashboard/')).toBe('/dashboard');
    expect(normalizePathname('/LOGIN/')).toBe('/login');
    expect(normalizePathname('/Signup/')).toBe('/signup');
    expect(normalizePathname('/Forgot-Password/')).toBe('/forgot-password');
    expect(normalizePathname('/')).toBe('/');
    expect(normalizePathname('/v/team-docs/')).toBe('/v/team-docs');
  });

  it('matches public, vault, and 404 routes accurately', () => {
    expect(matchRoute('/')).toEqual({ page: 'home' });
    expect(matchRoute('/new/')).toEqual({ page: 'new' });
    expect(matchRoute('/security/')).toEqual({ page: 'security' });
    expect(matchRoute('/status/')).toEqual({ page: 'status' });
    expect(matchRoute('/privacy')).toEqual({ page: 'privacy' });
    expect(matchRoute('/terms')).toEqual({ page: 'terms' });
    expect(matchRoute('/dashboard')).toEqual({ page: 'dashboard' });
    expect(matchRoute('/dashboard/logs')).toEqual({ page: 'dashboard-logs' });
    expect(matchRoute('/login')).toEqual({ page: 'login' });
    expect(matchRoute('/signup')).toEqual({ page: 'signup' });
    expect(matchRoute('/forgot-password')).toEqual({ page: 'forgot-password' });
    expect(matchRoute('/v/team-docs')).toEqual({ page: 'vault', vaultId: 'team-docs' });
    expect(matchRoute('/v/team-docs/logs')).toEqual({
      page: 'vault',
      vaultId: 'team-docs',
      subView: 'logs',
    });
    expect(matchRoute('/does-not-exist')).toEqual({ page: 'notfound' });
  });

  it('sets intentional robots directives and omits canonical on 404 and private vaults', () => {
    expect(getRouteMeta({ page: 'home' }).robots).toBe('index, follow');
    expect(getRouteMeta({ page: 'new' }).robots).toBe('index, follow');
    expect(getRouteMeta({ page: 'security' }).robots).toBe('index, follow');
    expect(getRouteMeta({ page: 'status' }).robots).toBe('index, follow');
    expect(getRouteMeta({ page: 'privacy' }).robots).toBe('index, follow');
    expect(getRouteMeta({ page: 'terms' }).robots).toBe('index, follow');
    expect(getRouteMeta({ page: 'dashboard' }).robots).toBe('noindex, follow');
    expect(getRouteMeta({ page: 'login' }).robots).toBe('noindex, follow');
    expect(getRouteMeta({ page: 'signup' }).robots).toBe('noindex, follow');
    expect(getRouteMeta({ page: 'forgot-password' }).robots).toBe('noindex, follow');

    const vaultMeta = getRouteMeta({ page: 'vault', vaultId: 'secret-id' });
    expect(vaultMeta.robots).toBe('noindex, nofollow');
    expect(vaultMeta.canonicalPath).toBeNull();

    const notFoundMeta = getRouteMeta({ page: 'notfound' });
    expect(notFoundMeta.robots).toBe('noindex, nofollow');
    expect(notFoundMeta.canonicalPath).toBeNull();
  });

  it('builds valid JSON-LD graphs with FAQ parity and inner-page breadcrumbs', () => {
    const homeLd = buildStructuredData({ page: 'home' });
    const homeGraph = homeLd['@graph'] as Array<Record<string, unknown>>;
    expect(homeGraph.map((n) => n['@type'])).toEqual([
      'Person',
      'WebSite',
      'WebApplication',
      'FAQPage',
    ]);
    const faqNode = homeGraph.find((n) => n['@type'] === 'FAQPage');
    const questions = faqNode?.mainEntity as Array<Record<string, unknown>>;
    expect(questions).toHaveLength(FAQ_ITEMS.length);

    const securityLd = buildStructuredData({ page: 'security' });
    const securityGraph = securityLd['@graph'] as Array<Record<string, unknown>>;
    expect(securityGraph.map((n) => n['@type'])).toEqual(['WebPage', 'BreadcrumbList']);

    const statusLd = buildStructuredData({ page: 'status' });
    const statusGraph = statusLd['@graph'] as Array<Record<string, unknown>>;
    expect(statusGraph.map((n) => n['@type'])).toEqual(['WebPage', 'BreadcrumbList']);

    const privacyLd = buildStructuredData({ page: 'privacy' });
    const privacyGraph = privacyLd['@graph'] as Array<Record<string, unknown>>;
    expect(privacyGraph.map((n) => n['@type'])).toEqual(['WebPage', 'BreadcrumbList']);
  });
});
