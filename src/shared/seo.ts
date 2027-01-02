export const SITE_URL = 'https://vaultlink-app.pages.dev';
export const OG_IMAGE_URL = `${SITE_URL}/og-image.png`;
export const OG_IMAGE_ALT =
  'VaultLink: private cloud folders locked in your browser with AES-256-GCM encryption';

export const AUTHOR_PROFILE = {
  name: 'Shajaf Khan',
  handle: 'ShajafKhan',
  githubUrl: 'https://github.com/ShajafKhan',
  repoUrl: 'https://github.com/ShajafKhan/VaultLink',
} as const;

export interface FaqItem {
  question: string;
  answer: string;
}

export const FAQ_ITEMS: readonly FaqItem[] = [
  {
    question: 'Can VaultLink recover a lost passphrase?',
    answer:
      'No. Passphrases never leave your browser and are never stored on any server. If a passphrase is lost, the encrypted vault cannot be decrypted or recovered.',
  },
  {
    question: 'What can the server see inside a vault?',
    answer:
      'The server receives only opaque encrypted blobs, the vault ID, a 16-byte random salt, 12-byte initialization vectors, the SHA-256 hash of a derived edit token, byte sizes, and the expiration timestamp. Plaintext files, original filenames, MIME types, and folder labels stay encrypted inside your browser.',
  },
  {
    question: 'Do I need an account to create or open a vault?',
    answer:
      'No. You can upload files, encrypt them locally, and share one vault link and passphrase without creating an account. Optional dashboard sign-in supports Google, GitHub, email magic links, and passkeys when enabled on the deployment so you can keep track of vault links, link existing vaults, and delete them anytime.',
  },
  {
    question: 'How long do encrypted vaults stay online?',
    answer:
      'Vaults expire automatically after 24 hours, 7, 30, 90, or 360 days depending on the retention window chosen at creation. Expired vaults and their encrypted blobs are purged by a scheduled daily cleanup job, or you can delete them immediately.',
  },
  {
    question: 'What are the file and vault size limits?',
    answer:
      'Each file can be up to 50 MB plaintext, and each vault supports up to 250 MB total encrypted capacity (including the 16-byte AES-GCM authentication tag per file).',
  },
  {
    question: 'Are private vault links indexed by search engines?',
    answer:
      'No. Vault paths under /v/ are disallowed in robots.txt and carry X-Robots-Tag: noindex, nofollow headers. Responses also send Referrer-Policy: no-referrer so vault links are not leaked in referrer headers.',
  },
] as const;

export type AppRoute =
  | { page: 'home' }
  | { page: 'new' }
  | { page: 'vault'; vaultId: string; subView?: 'logs' }
  | { page: 'dashboard' }
  | { page: 'dashboard-logs' }
  | { page: 'login' }
  | { page: 'signup' }
  | { page: 'forgot-password' }
  | { page: 'security' }
  | { page: 'status' }
  | { page: 'privacy' }
  | { page: 'terms' }
  | { page: 'notfound' };

export type RoutePageKey = AppRoute['page'];

export interface BreadcrumbItem {
  label: string;
  href: string;
}

export interface RouteMeta {
  title: string;
  description: string;
  robots: string;
  canonicalPath: string | null;
  ogPath: string;
  breadcrumbs: readonly BreadcrumbItem[];
}

export const STATIC_ROUTE_SLUGS = new Set([
  '/',
  '/new',
  '/dashboard',
  '/dashboard/logs',
  '/login',
  '/signup',
  '/forgot-password',
  '/security',
  '/status',
  '/privacy',
  '/terms',
]);

export function normalizePathname(raw: string): string {
  const collapsed = raw.replace(/\/{2,}/g, '/');
  const trimmed = collapsed.replace(/\/+$/, '') || '/';
  const lower = trimmed.toLowerCase();
  if (STATIC_ROUTE_SLUGS.has(lower)) {
    return lower;
  }
  if (lower.startsWith('/v/')) {
    return `/v/${trimmed.slice(3)}`;
  }
  return trimmed;
}

export function matchRoute(pathname: string): AppRoute {
  const normalized = normalizePathname(pathname);
  if (normalized === '/') return { page: 'home' };
  if (normalized === '/new') return { page: 'new' };
  if (normalized === '/dashboard') return { page: 'dashboard' };
  if (normalized === '/dashboard/logs') return { page: 'dashboard-logs' };
  if (normalized === '/login') return { page: 'login' };
  if (normalized === '/signup') return { page: 'signup' };
  if (normalized === '/forgot-password') return { page: 'forgot-password' };
  if (normalized === '/security') return { page: 'security' };
  if (normalized === '/status') return { page: 'status' };
  if (normalized === '/privacy') return { page: 'privacy' };
  if (normalized === '/terms') return { page: 'terms' };
  const vaultLogsMatch = normalized.match(/^\/v\/([^/]+)\/logs$/i);
  if (vaultLogsMatch) {
    try {
      return { page: 'vault', vaultId: decodeURIComponent(vaultLogsMatch[1]), subView: 'logs' };
    } catch {
      return { page: 'notfound' };
    }
  }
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

export function getRouteMeta(route: AppRoute): RouteMeta {
  switch (route.page) {
    case 'home':
      return {
        title: 'VaultLink | Zero-Knowledge Encrypted Folders',
        description:
          'Create passphrase-encrypted cloud folders directly in your browser. Files, filenames, and metadata are encrypted with AES-256-GCM before upload.',
        robots: 'index, follow',
        canonicalPath: '/',
        ogPath: '/',
        breadcrumbs: [],
      };
    case 'new':
      return {
        title: 'Create Encrypted Vault | VaultLink',
        description:
          'Encrypt files locally with AES-256-GCM, PBKDF2-SHA-256, and HKDF before uploading to a temporary shareable VaultLink folder.',
        robots: 'index, follow',
        canonicalPath: '/new',
        ogPath: '/new',
        breadcrumbs: [
          { label: 'Home', href: '/' },
          { label: 'New Vault', href: '/new' },
        ],
      };
    case 'security':
      return {
        title: 'Security Architecture | VaultLink',
        description:
          'Technical overview of VaultLink v1 client-side encryption (PBKDF2-SHA-256, HKDF, AES-256-GCM), D1/R2 data-at-rest boundaries, threat model, and DevTools verification steps.',
        robots: 'index, follow',
        canonicalPath: '/security',
        ogPath: '/security',
        breadcrumbs: [
          { label: 'Home', href: '/' },
          { label: 'Security', href: '/security' },
        ],
      };
    case 'status':
      return {
        title: 'System Status | VaultLink',
        description:
          'Live health and readiness check for the VaultLink API, Cloudflare D1 metadata database, and Cloudflare R2 encrypted blob storage.',
        robots: 'index, follow',
        canonicalPath: '/status',
        ogPath: '/status',
        breadcrumbs: [
          { label: 'Home', href: '/' },
          { label: 'Status', href: '/status' },
        ],
      };
    case 'privacy':
      return {
        title: 'Privacy Policy | VaultLink',
        description:
          'Learn what opaque metadata VaultLink stores, what plaintext data never leaves your browser, and how vault expiration and deletion work.',
        robots: 'index, follow',
        canonicalPath: '/privacy',
        ogPath: '/privacy',
        breadcrumbs: [
          { label: 'Home', href: '/' },
          { label: 'Privacy Policy', href: '/privacy' },
        ],
      };
    case 'terms':
      return {
        title: 'Terms of Service | VaultLink',
        description:
          'Terms of service for VaultLink covering acceptable use, no passphrase recovery, 50 MB / 250 MB storage limits, and abuse reporting.',
        robots: 'index, follow',
        canonicalPath: '/terms',
        ogPath: '/terms',
        breadcrumbs: [
          { label: 'Home', href: '/' },
          { label: 'Terms of Service', href: '/terms' },
        ],
      };
    case 'dashboard':
      return {
        title: 'Account Dashboard | VaultLink',
        description:
          'Manage optional VaultLink vaults linked to your account with opaque metadata only. Passphrases and filenames never leave your browser.',
        robots: 'noindex, follow',
        canonicalPath: '/dashboard',
        ogPath: '/dashboard',
        breadcrumbs: [
          { label: 'Home', href: '/' },
          { label: 'Dashboard', href: '/dashboard' },
        ],
      };
    case 'dashboard-logs':
      return {
        title: 'Account Activity Logs | VaultLink',
        description:
          'Review opaque local browser activity events for your VaultLink account and vaults.',
        robots: 'noindex, follow',
        canonicalPath: '/dashboard/logs',
        ogPath: '/dashboard/logs',
        breadcrumbs: [
          { label: 'Home', href: '/' },
          { label: 'Dashboard', href: '/dashboard' },
          { label: 'Activity Logs', href: '/dashboard/logs' },
        ],
      };
    case 'login':
      return {
        title: 'Log In | VaultLink',
        description:
          'Log in to VaultLink with Google, GitHub, a passkey, or a one-time email link to manage your optional dashboard.',
        robots: 'noindex, follow',
        canonicalPath: '/login',
        ogPath: '/login',
        breadcrumbs: [
          { label: 'Home', href: '/' },
          { label: 'Log in', href: '/login' },
        ],
      };
    case 'signup':
      return {
        title: 'Sign Up | VaultLink',
        description:
          'Create an optional passwordless VaultLink account to track and manage encrypted vault links with zero-knowledge privacy.',
        robots: 'noindex, follow',
        canonicalPath: '/signup',
        ogPath: '/signup',
        breadcrumbs: [
          { label: 'Home', href: '/' },
          { label: 'Sign up', href: '/signup' },
        ],
      };
    case 'forgot-password':
      return {
        title: 'Account Access & Passphrase Recovery | VaultLink',
        description:
          'Recover passwordless VaultLink account access via email link or OAuth. Lost vault encryption passphrases cannot be reset or recovered.',
        robots: 'noindex, follow',
        canonicalPath: '/forgot-password',
        ogPath: '/forgot-password',
        breadcrumbs: [
          { label: 'Home', href: '/' },
          { label: 'Account recovery', href: '/forgot-password' },
        ],
      };
    case 'vault': {
      const vaultPath = `/v/${encodeURIComponent(route.vaultId)}`;
      return {
        title: 'Encrypted Vault | VaultLink',
        description:
          'Decrypt and manage an end-to-end encrypted VaultLink folder locally inside your browser.',
        robots: 'noindex, nofollow',
        canonicalPath: null,
        ogPath: vaultPath,
        breadcrumbs: [],
      };
    }
    case 'notfound':
      return {
        title: 'Page Not Found | VaultLink',
        description:
          'The requested page or encrypted vault could not be found on VaultLink.',
        robots: 'noindex, nofollow',
        canonicalPath: null,
        ogPath: '/404',
        breadcrumbs: [],
      };
  }
}

export function buildStructuredData(route: AppRoute): Record<string, unknown> {
  const meta = getRouteMeta(route);
  const authorNode = {
    '@type': 'Person',
    '@id': `${SITE_URL}/#author`,
    name: AUTHOR_PROFILE.name,
    url: AUTHOR_PROFILE.githubUrl,
    sameAs: [AUTHOR_PROFILE.githubUrl],
  };

  if (route.page === 'home') {
    return {
      '@context': 'https://schema.org',
      '@graph': [
        authorNode,
        {
          '@type': 'WebSite',
          '@id': `${SITE_URL}/#website`,
          name: 'VaultLink',
          url: `${SITE_URL}/`,
          description: meta.description,
          inLanguage: 'en',
          author: { '@id': `${SITE_URL}/#author` },
        },
        {
          '@type': 'WebApplication',
          '@id': `${SITE_URL}/#app`,
          name: 'VaultLink',
          url: `${SITE_URL}/`,
          applicationCategory: 'SecurityApplication',
          operatingSystem: 'Any modern web browser',
          browserRequirements: 'Requires Web Crypto API support',
          description: meta.description,
          image: OG_IMAGE_URL,
          isAccessibleForFree: true,
          offers: {
            '@type': 'Offer',
            price: '0',
            priceCurrency: 'USD',
          },
          featureList: [
            'Client-side AES-256-GCM file and manifest encryption',
            'PBKDF2 SHA-256 (600,000 iterations) with HKDF key separation',
            'Encrypted filenames, MIME types, and folder labels',
            'Shareable vault links with optional custom slugs and SVG QR codes',
            'Automatic expiration windows from 24 hours to 360 days',
          ],
          author: { '@id': `${SITE_URL}/#author` },
          codeRepository: AUTHOR_PROFILE.repoUrl,
        },
        {
          '@type': 'FAQPage',
          '@id': `${SITE_URL}/#faq`,
          mainEntity: FAQ_ITEMS.map((item) => ({
            '@type': 'Question',
            name: item.question,
            acceptedAnswer: {
              '@type': 'Answer',
              text: item.answer,
            },
          })),
        },
      ],
    };
  }

  const graph: Record<string, unknown>[] = [];
  if (meta.canonicalPath) {
    graph.push({
      '@type': 'WebPage',
      '@id': `${SITE_URL}${meta.canonicalPath}#webpage`,
      url: `${SITE_URL}${meta.canonicalPath}`,
      name: meta.title,
      description: meta.description,
      inLanguage: 'en',
      isPartOf: { '@id': `${SITE_URL}/#website` },
      author: { '@id': `${SITE_URL}/#author` },
    });
  }
  if (meta.breadcrumbs.length > 0) {
    graph.push({
      '@type': 'BreadcrumbList',
      itemListElement: meta.breadcrumbs.map((crumb, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        name: crumb.label,
        item: `${SITE_URL}${crumb.href}`,
      })),
    });
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}
