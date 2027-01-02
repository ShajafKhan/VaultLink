import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const ssrDir = path.join(rootDir, 'dist-ssr');

function escapeAttr(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function escapeText(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function applyMeta(template, meta) {
  let out = template;
  out = out.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeText(meta.title)}</title>`);
  out = out.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${escapeAttr(meta.description)}" />`
  );
  out = out.replace(
    /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="robots" content="${escapeAttr(meta.robots)}" />`
  );
  if (meta.canonicalUrl) {
    out = out.replace(
      /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
      `<link rel="canonical" href="${escapeAttr(meta.canonicalUrl)}" />`
    );
  } else {
    out = out.replace(/\s*<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i, '');
  }
  out = out.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${escapeAttr(meta.title)}" />`
  );
  out = out.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${escapeAttr(meta.description)}" />`
  );
  out = out.replace(
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:url" content="${escapeAttr(meta.ogUrl)}" />`
  );
  out = out.replace(
    /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image" content="${escapeAttr(meta.ogImage)}" />`
  );
  out = out.replace(
    /<meta\s+property="og:image:alt"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image:alt" content="${escapeAttr(meta.ogImageAlt)}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${escapeAttr(meta.title)}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${escapeAttr(meta.description)}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:image" content="${escapeAttr(meta.ogImage)}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:image:alt"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:image:alt" content="${escapeAttr(meta.ogImageAlt)}" />`
  );

  const ldTag = meta.jsonLd
    ? `<script id="vaultlink-ld-json" type="application/ld+json">${meta.jsonLd.replaceAll('</script', '<\\/script')}</script>`
    : '';
  out = out.replace('<!--ssr-head-->', ldTag);
  return out;
}

const ROUTES = [
  { path: '/', outFile: 'index.html' },
  { path: '/new', outFile: 'new.html' },
  { path: '/dashboard', outFile: 'dashboard.html' },
  { path: '/dashboard/logs', outFile: 'dashboard/logs.html' },
  { path: '/login', outFile: 'login.html' },
  { path: '/signup', outFile: 'signup.html' },
  { path: '/forgot-password', outFile: 'forgot-password.html' },
  { path: '/security', outFile: 'security.html' },
  { path: '/status', outFile: 'status.html' },
  { path: '/privacy', outFile: 'privacy.html' },
  { path: '/terms', outFile: 'terms.html' },
  { path: '/__404__', outFile: '404.html' },
];

async function run() {
  const templatePath = path.join(distDir, 'index.html');
  const template = await readFile(templatePath, 'utf8');
  const entryUrl = pathToFileURL(path.join(ssrDir, 'entry-server.js')).href;
  const { renderRoute } = await import(entryUrl);

  for (const route of ROUTES) {
    const rendered = renderRoute(route.path);
    const pageHtml = applyMeta(template, rendered).replace(
      '<div id="root"><!--ssr-outlet--></div>',
      `<div id="root" data-prerendered="true">${rendered.html}</div>`
    );
    const target = path.join(distDir, route.outFile);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, pageHtml, 'utf8');
    console.log(`prerendered ${route.path} -> dist/${route.outFile}`);
  }

  // Dedicated noindex client-only SPA shell for /v/:vaultId rewritten by public/_redirects
  const vaultHtml = applyMeta(template, {
    title: 'Encrypted Vault | VaultLink',
    description:
      'Decrypt and manage an end-to-end encrypted VaultLink folder locally inside your browser.',
    robots: 'noindex, nofollow',
    canonicalUrl: null,
    ogUrl: 'https://vaultlink-app.pages.dev/v/',
    ogImage: 'https://vaultlink-app.pages.dev/og-image.png',
    ogImageAlt:
      'VaultLink: private cloud folders locked in your browser with AES-256-GCM encryption',
    jsonLd: null,
  }).replace('<div id="root"><!--ssr-outlet--></div>', '<div id="root"></div>');
  await writeFile(path.join(distDir, 'vault.html'), vaultHtml, 'utf8');
  console.log('generated client shell -> dist/vault.html');

  await rm(ssrDir, { recursive: true, force: true });
}

run().catch((err) => {
  console.error('Prerender failed:', err);
  process.exitCode = 1;
});
