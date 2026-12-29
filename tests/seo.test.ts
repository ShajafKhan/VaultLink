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
    expect(normalizePathname('//Privacy///')).toBe('/privacy');
    expect(normalizePathname('/TERMS/')).toBe('/terms');
    expect(normalizePathname('/Dashboard/')).toBe('/dashboard');
    expect(normalizePathname('/')).toBe('/');
    expect(normalizePathname('/v/team-docs/')).toBe('/v/team-docs');
  });

  it('matches public, vault, and 404 routes accurately', () => {
    expect(matchRoute('/')).toEqual({ page: 'home' });
    expect(matchRoute('/new/')).toEqual({ page: 'new' });
    expect(matchRoute('/privacy')).toEqual({ page: 'privacy' });
    expect(matchRoute('/terms')).toEqual({ page: 'terms' });
    expect(matchRoute('/dashboard')).toEqual({ page: 'dashboard' });
    expect(matchRoute('/v/team-docs')).toEqual({ page: 'vault', vaultId: 'team-docs' });
    expect(matchRoute('/does-not-exist')).toEqual({ page: 'notfound' });
  });

  it('sets intentional robots directives and omits canonical on 404 and private vaults', () => {
    expect(getRouteMeta({ page: 'home' }).robots).toBe('index, follow');
    expect(getRouteMeta({ page: 'new' }).robots).toBe('index, follow');
    expect(getRouteMeta({ page: 'privacy' }).robots).toBe('index, follow');
    expect(getRouteMeta({ page: 'terms' }).robots).toBe('index, follow');
    expect(getRouteMeta({ page: 'dashboard' }).robots).toBe('noindex, follow');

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

    const privacyLd = buildStructuredData({ page: 'privacy' });
    const privacyGraph = privacyLd['@graph'] as Array<Record<string, unknown>>;
    expect(privacyGraph.map((n) => n['@type'])).toEqual(['WebPage', 'BreadcrumbList']);
  });
});
