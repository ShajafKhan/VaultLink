import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  accessVaultRequestSchema,
  commitManifestRequestSchema,
  createVaultRequestSchema,
  EDIT_TOKEN_HEX_REGEX,
  FILE_ID_REGEX,
  MAX_ENCRYPTED_FILE_BYTES,
  MAX_FILE_BYTES,
  MAX_MANIFEST_BYTES,
  MAX_VAULT_BYTES,
  presignFileRequestSchema,
  reportVaultRequestSchema,
  VAULT_ID_REGEX,
} from './src/shared/schemas.ts';

interface StoredFileMeta {
  id: string;
  vaultId: string;
  sizeBytes: number;
  status: 'pending' | 'committed';
  createdAt: string;
}

interface StoredVault {
  id: string;
  salt: string;
  manifestIv: string;
  manifestVersion: number;
  manifestReady: boolean;
  editTokenHash: string;
  totalBytes: number;
  expiresAt: string;
  createdAt: string;
}

interface AbuseReport {
  id: string;
  vaultId: string;
  reason: string;
  note?: string;
  createdAt: string;
}

interface UploadTokenRecord {
  kind: 'manifest' | 'file';
  vaultId: string;
  fileId?: string;
  expectedSizeBytes?: number;
  manifestIv?: string;
  baseVersion?: number;
  committedFileIds?: string[];
  removedFileIds?: string[];
  isInitialManifest?: boolean;
  expiresAtMs: number;
  used: boolean;
}

interface DownloadTokenRecord {
  kind: 'manifest' | 'file';
  vaultId: string;
  fileId?: string;
  expiresAtMs: number;
}

// In-memory backing store (ephemeral in this runtime environment)
const vaults = new Map<string, StoredVault>();
const filesByVault = new Map<string, Map<string, StoredFileMeta>>();
const blobs = new Map<string, Buffer>(); // key: `vaults/{vaultId}/manifest.enc` or `vaults/{vaultId}/{fileId}`
const abuseReports: AbuseReport[] = [];
const uploadTokens = new Map<string, UploadTokenRecord>();
const downloadTokens = new Map<string, DownloadTokenRecord>();
const rateLimits = new Map<string, { count: number; resetAtMs: number }>();

const PORT = Number(process.env.PORT ?? 3000);
const HOST = '0.0.0.0';
const TOKEN_TTL_MS = 5 * 60 * 1000;
const ORPHAN_PENDING_TTL_MS = 60 * 60 * 1000;
const URL_SAFE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';

function generateVaultId(): string {
  const bytes = crypto.randomBytes(10);
  let id = '';
  for (let i = 0; i < 10; i++) {
    id += URL_SAFE_ALPHABET[bytes[i] % URL_SAFE_ALPHABET.length];
  }
  return id;
}

function generateOpaqueToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function constantTimeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

function verifyEditToken(tokenHeader: string | undefined, expectedHashHex: string): boolean {
  if (!tokenHeader || !EDIT_TOKEN_HEX_REGEX.test(tokenHeader)) {
    return false;
  }
  const actualHashHex = sha256Hex(tokenHeader.toLowerCase());
  return constantTimeHexEqual(actualHashHex, expectedHashHex.toLowerCase());
}

function manifestBlobKey(vaultId: string): string {
  return `vaults/${vaultId}/manifest.enc`;
}

function fileBlobKey(vaultId: string, fileId: string): string {
  return `vaults/${vaultId}/${fileId}`;
}

function purgeVault(vaultId: string): boolean {
  const existed = vaults.delete(vaultId);
  const vaultFiles = filesByVault.get(vaultId);
  if (vaultFiles) {
    for (const fileId of vaultFiles.keys()) {
      blobs.delete(fileBlobKey(vaultId, fileId));
    }
    filesByVault.delete(vaultId);
  }
  blobs.delete(manifestBlobKey(vaultId));
  return existed;
}

function isExpired(iso: string): boolean {
  return Date.parse(iso) <= Date.now();
}

function runCleanup(): void {
  const now = Date.now();
  for (const [vaultId, vault] of vaults.entries()) {
    const expired = Date.parse(vault.expiresAt) <= now;
    const abandonedInit = !vault.manifestReady && now - Date.parse(vault.createdAt) > ORPHAN_PENDING_TTL_MS;
    if (expired || abandonedInit) {
      purgeVault(vaultId);
      continue;
    }
    const vaultFiles = filesByVault.get(vaultId);
    if (!vaultFiles) continue;
    for (const [fileId, meta] of vaultFiles.entries()) {
      if (meta.status === 'pending' && now - Date.parse(meta.createdAt) > ORPHAN_PENDING_TTL_MS) {
        blobs.delete(fileBlobKey(vaultId, fileId));
        vaultFiles.delete(fileId);
      }
    }
  }
  for (const [token, rec] of uploadTokens.entries()) {
    if (rec.expiresAtMs <= now || rec.used) uploadTokens.delete(token);
  }
  for (const [token, rec] of downloadTokens.entries()) {
    if (rec.expiresAtMs <= now) downloadTokens.delete(token);
  }
  for (const [key, bucket] of rateLimits.entries()) {
    if (bucket.resetAtMs <= now) rateLimits.delete(key);
  }
}

const cleanupTimer = setInterval(runCleanup, 60 * 60 * 1000);
cleanupTimer.unref();

function redactPath(rawPath: string): string {
  return rawPath.replace(
    /\/api\/blob\/(upload|download)\/[^/?#]+/gi,
    '/api/blob/$1/[redacted]'
  );
}

function sendProblem(
  req: Request,
  res: Response,
  status: number,
  typeSlug: string,
  title: string,
  detail: string
): void {
  const requestId = (res.locals.requestId as string) ?? crypto.randomUUID();
  res.status(status).type('application/problem+json').json({
    type: `https://vaultlink.app/errors/${typeSlug}`,
    title,
    status,
    detail,
    instance: redactPath(req.originalUrl),
    requestId,
  });
}

function checkRateLimit(bucketKey: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  if (rateLimits.size > 5000) {
    for (const [key, bucket] of rateLimits.entries()) {
      if (bucket.resetAtMs <= now) rateLimits.delete(key);
    }
    if (rateLimits.size > 10000) {
      const oldestKey = rateLimits.keys().next().value;
      if (oldestKey !== undefined) rateLimits.delete(oldestKey);
    }
  }
  const existing = rateLimits.get(bucketKey);
  if (!existing || existing.resetAtMs <= now) {
    rateLimits.set(bucketKey, { count: 1, resetAtMs: now + windowMs });
    return true;
  }
  if (existing.count >= maxRequests) {
    return false;
  }
  existing.count += 1;
  return true;
}

function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

async function verifyTurnstileIfConfigured(token: string | undefined, remoteIp: string): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) return true;
  if (!token) return false;

  try {
    const body = new URLSearchParams({
      secret,
      response: token,
      remoteip: remoteIp,
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const resp = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body,
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) return false;
    const data = (await resp.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}

function recalcTotalBytes(vaultId: string): number {
  const vaultFiles = filesByVault.get(vaultId);
  if (!vaultFiles) return 0;
  let total = 0;
  for (const meta of vaultFiles.values()) {
    if (meta.status === 'committed') {
      total += meta.sizeBytes;
    }
  }
  return total;
}

function logRequest(req: Request, status: number, durationMs: number, requestId: string): void {
  // Structured JSON log without sensitive headers, passphrases, tokens, or bodies
  console.log(
    JSON.stringify({
      level: status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info',
      requestId,
      method: req.method,
      path: redactPath(req.path),
      status,
      durationMs,
      ts: new Date().toISOString(),
    })
  );
}

export async function createApp(options?: {
  mountStaticOrVite?: boolean;
  listen?: boolean;
}): Promise<express.Express> {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  const isProd = process.env.NODE_ENV === 'production';

  const cspDirectives = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'self' blob:",
    "frame-ancestors 'self'",
    "frame-src 'self' blob: https://challenges.cloudflare.com",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "font-src 'self' https://fonts.gstatic.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
    isProd
      ? "connect-src 'self' https://challenges.cloudflare.com"
      : "connect-src 'self' ws: wss: https://challenges.cloudflare.com",
  ].join('; ');

  const rawAppUrl = process.env.APP_URL?.trim();
  let allowedOrigin: string | null = null;
  if (rawAppUrl) {
    try {
      allowedOrigin = new URL(rawAppUrl).origin;
    } catch {
      allowedOrigin = null;
    }
  }

  // Security headers (same-origin framing allowed for inline PDF preview)
  app.use((req: Request, res: Response, next: NextFunction) => {
    const requestId = `req_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const start = Date.now();
    res.locals.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Content-Security-Policy', cspDirectives);
    if (isProd) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    const isApiOrHealth = req.path.startsWith('/api/') || req.path === '/health';
    if (isApiOrHealth) {
      res.setHeader('Cache-Control', 'no-store');
    }

    if (req.path.startsWith('/api/') && allowedOrigin) {
      const origin = req.headers.origin;
      if (origin && origin === allowedOrigin) {
        res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Edit-Token, Authorization');
        res.setHeader('Access-Control-Max-Age', '600');
        if (req.method === 'OPTIONS') {
          res.status(204).end();
          return;
        }
      } else if (origin && req.method === 'OPTIONS') {
        res.status(403).end();
        return;
      }
    }

    res.on('finish', () => {
      if (isApiOrHealth) {
        logRequest(req, res.statusCode, Date.now() - start, requestId);
      }
    });
    next();
  });

  // Raw binary upload route must be registered before express.json()
  app.put(
    '/api/blob/upload/:token',
    express.raw({
      type: () => true,
      limit: MAX_ENCRYPTED_FILE_BYTES + 1024,
    }),
    (req: Request, res: Response) => {
      const ip = getClientIp(req);
      if (!checkRateLimit(`blob-upload:${ip}`, 120, 15 * 60 * 1000)) {
        sendProblem(req, res, 429, 'rate-limited', 'Too many requests', 'Please wait before uploading more data.');
        return;
      }

      const token = String(req.params.token ?? '');
      const record = uploadTokens.get(token);
      if (!record || record.used || record.expiresAtMs <= Date.now()) {
        sendProblem(req, res, 403, 'invalid-upload-token', 'Upload link expired', 'This upload URL is invalid or expired.');
        return;
      }

      const vault = vaults.get(record.vaultId);
      if (!vault || isExpired(vault.expiresAt)) {
        sendProblem(req, res, 404, 'vault-not-found', 'Vault not found', 'This vault does not exist or has expired.');
        return;
      }

      const body = req.body as Buffer;
      if (!Buffer.isBuffer(body) || body.length === 0) {
        sendProblem(req, res, 400, 'empty-blob', 'Empty upload', 'Encrypted payload cannot be empty.');
        return;
      }

      if (record.kind === 'manifest') {
        if (body.length > MAX_MANIFEST_BYTES) {
          sendProblem(req, res, 413, 'manifest-too-large', 'Manifest too large', 'Encrypted manifest exceeds maximum allowed size.');
          return;
        }
        if (!record.isInitialManifest && record.baseVersion !== undefined && vault.manifestVersion !== record.baseVersion) {
          record.used = true;
          uploadTokens.delete(token);
          sendProblem(
            req,
            res,
            409,
            'version-conflict',
            'Vault was modified elsewhere',
            'Reload the vault to fetch the latest file list before saving changes.'
          );
          return;
        }

        const vaultFiles = filesByVault.get(vault.id) ?? new Map<string, StoredFileMeta>();
        const removedSet = new Set(record.removedFileIds ?? []);
        const committedSet = new Set(record.committedFileIds ?? []);

        // Compute projected total non-destructively before mutating state
        let nextTotalBytes = 0;
        if (record.isInitialManifest) {
          nextTotalBytes = recalcTotalBytes(vault.id);
        } else {
          for (const [fId, meta] of vaultFiles.entries()) {
            if (removedSet.has(fId)) continue;
            const willBeCommitted =
              meta.status === 'committed' ||
              (committedSet.has(fId) && blobs.has(fileBlobKey(vault.id, fId)));
            if (willBeCommitted) {
              nextTotalBytes += meta.sizeBytes;
            }
          }
        }

        if (nextTotalBytes > MAX_VAULT_BYTES) {
          record.used = true;
          uploadTokens.delete(token);
          sendProblem(
            req,
            res,
            413,
            'quota-exceeded',
            'Vault storage limit reached',
            'Total encrypted size exceeds the 250 MB limit.'
          );
          return;
        }

        filesByVault.set(vault.id, vaultFiles);
        if (!record.isInitialManifest) {
          for (const fId of committedSet) {
            if (removedSet.has(fId)) continue;
            const meta = vaultFiles.get(fId);
            if (meta && blobs.has(fileBlobKey(vault.id, fId))) {
              meta.status = 'committed';
            }
          }
          for (const fId of removedSet) {
            vaultFiles.delete(fId);
            blobs.delete(fileBlobKey(vault.id, fId));
          }
        }

        record.used = true;
        uploadTokens.delete(token);
        blobs.set(manifestBlobKey(vault.id), body);
        if (record.manifestIv) {
          vault.manifestIv = record.manifestIv;
        }
        vault.totalBytes = nextTotalBytes;
        if (!record.isInitialManifest) {
          vault.manifestVersion += 1;
        }
        vault.manifestReady = true;

        res.status(200).json({
          manifestVersion: vault.manifestVersion,
          totalBytes: vault.totalBytes,
        });
        return;
      }

      // File blob upload
      const fileId = record.fileId;
      if (!fileId) {
        sendProblem(req, res, 400, 'invalid-token', 'Invalid upload token', 'Upload token is missing file target.');
        return;
      }
      if (body.length > MAX_ENCRYPTED_FILE_BYTES) {
        sendProblem(req, res, 413, 'file-too-large', 'File too large', 'File exceeds the 50 MB limit.');
        return;
      }
      if (record.expectedSizeBytes !== undefined && Math.abs(body.length - record.expectedSizeBytes) > 0) {
        sendProblem(req, res, 400, 'size-mismatch', 'Upload size mismatch', 'Uploaded blob size does not match reserved size.');
        return;
      }

      const vaultFiles = filesByVault.get(vault.id);
      const fileMeta = vaultFiles?.get(fileId);
      if (!fileMeta) {
        sendProblem(req, res, 404, 'file-not-found', 'File record missing', 'Reserved file entry was not found.');
        return;
      }

      record.used = true;
      uploadTokens.delete(token);
      blobs.set(fileBlobKey(vault.id, fileId), body);
      fileMeta.sizeBytes = body.length;
      res.status(204).end();
    }
  );

  app.get('/api/blob/download/:token', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`blob-download:${ip}`, 240, 15 * 60 * 1000)) {
      sendProblem(req, res, 429, 'rate-limited', 'Too many requests', 'Please wait before downloading more data.');
      return;
    }

    const token = String(req.params.token ?? '');
    const record = downloadTokens.get(token);
    if (!record || record.expiresAtMs <= Date.now()) {
      sendProblem(req, res, 403, 'invalid-download-token', 'Download link expired', 'This download URL is invalid or expired.');
      return;
    }

    const vault = vaults.get(record.vaultId);
    if (!vault || isExpired(vault.expiresAt)) {
      sendProblem(req, res, 404, 'vault-not-found', 'Vault not found', 'This vault does not exist or has expired.');
      return;
    }

    const key =
      record.kind === 'manifest'
        ? manifestBlobKey(vault.id)
        : record.fileId
          ? fileBlobKey(vault.id, record.fileId)
          : '';
    const data = key ? blobs.get(key) : undefined;
    if (!data) {
      sendProblem(req, res, 404, 'blob-not-found', 'Encrypted blob not found', 'The requested encrypted data could not be located.');
      return;
    }

    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Length', String(data.length));
    res.status(200).send(data);
  });

  app.use(express.json({ limit: '256kb' }));

  app.get('/health', (_req: Request, res: Response) => {
    res.json({ ok: true, status: 'ready', ts: new Date().toISOString() });
  });

  app.get('/api/config', (_req: Request, res: Response) => {
    const turnstileSiteKey = process.env.VITE_TURNSTILE_SITE_KEY?.trim() || null;
    const turnstileEnabled = Boolean(process.env.TURNSTILE_SECRET_KEY?.trim() && turnstileSiteKey);
    res.json({
      turnstileEnabled,
      turnstileSiteKey: turnstileEnabled ? turnstileSiteKey : null,
      googleOAuthEnabled: false,
      maxFileBytes: MAX_FILE_BYTES,
      maxVaultBytes: MAX_VAULT_BYTES,
    });
  });

  app.post('/api/vaults', async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`create:${ip}`, 30, 15 * 60 * 1000)) {
      sendProblem(req, res, 429, 'rate-limited', 'Too many requests', 'Please wait before creating another vault.');
      return;
    }

    const parsed = createVaultRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      sendProblem(
        req,
        res,
        400,
        'invalid-request',
        'Invalid vault request',
        parsed.error.issues[0]?.message ?? 'Request body failed validation.'
      );
      return;
    }

    const turnstileOk = await verifyTurnstileIfConfigured(parsed.data.turnstileToken, ip);
    if (!turnstileOk) {
      sendProblem(req, res, 403, 'turnstile-failed', 'Verification failed', 'Bot verification could not be confirmed.');
      return;
    }

    let vaultId: string;
    if (parsed.data.customSlug) {
      if (vaults.has(parsed.data.customSlug)) {
        sendProblem(
          req,
          res,
          409,
          'slug-unavailable',
          'Custom URL unavailable',
          'That custom URL is already in use. Choose another name or leave it blank.'
        );
        return;
      }
      vaultId = parsed.data.customSlug;
    } else {
      vaultId = generateVaultId();
      while (vaults.has(vaultId)) {
        vaultId = generateVaultId();
      }
    }

    const now = new Date();
    const ttlDays = parsed.data.ttlDays ?? 30;
    const expiresAt = new Date(now.getTime() + ttlDays * 24 * 60 * 60 * 1000).toISOString();

    const vault: StoredVault = {
      id: vaultId,
      salt: parsed.data.salt,
      manifestIv: parsed.data.manifestIv,
      manifestVersion: 1,
      manifestReady: false,
      editTokenHash: parsed.data.editTokenHash.toLowerCase(),
      totalBytes: 0,
      expiresAt,
      createdAt: now.toISOString(),
    };
    vaults.set(vaultId, vault);
    filesByVault.set(vaultId, new Map());

    const uploadToken = generateOpaqueToken();
    uploadTokens.set(uploadToken, {
      kind: 'manifest',
      vaultId,
      manifestIv: parsed.data.manifestIv,
      baseVersion: 1,
      isInitialManifest: true,
      expiresAtMs: Date.now() + TOKEN_TTL_MS,
      used: false,
    });

    res.status(201).json({
      vaultId,
      manifestUploadUrl: `/api/blob/upload/${uploadToken}`,
      manifestVersion: 1,
      expiresAt,
    });
  });

  app.post('/api/vaults/:id/access', async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`access:${ip}`, 120, 15 * 60 * 1000)) {
      sendProblem(req, res, 429, 'rate-limited', 'Too many requests', 'Please wait before trying to access this vault again.');
      return;
    }

    const vaultId = String(req.params.id ?? '');
    if (!VAULT_ID_REGEX.test(vaultId)) {
      sendProblem(req, res, 404, 'vault-not-found', 'Vault not found', 'No vault exists at this address.');
      return;
    }

    const parsed = accessVaultRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      sendProblem(req, res, 400, 'invalid-request', 'Invalid request', 'Request body failed validation.');
      return;
    }

    const turnstileOk = await verifyTurnstileIfConfigured(parsed.data.turnstileToken, ip);
    if (!turnstileOk) {
      sendProblem(req, res, 403, 'turnstile-failed', 'Verification failed', 'Bot verification could not be confirmed.');
      return;
    }

    const vault = vaults.get(vaultId);
    if (!vault || isExpired(vault.expiresAt)) {
      if (vault) purgeVault(vaultId);
      sendProblem(req, res, 404, 'vault-not-found', 'Vault not found', 'This vault does not exist or has expired.');
      return;
    }

    if (!vault.manifestReady || !blobs.has(manifestBlobKey(vaultId))) {
      sendProblem(req, res, 404, 'manifest-unavailable', 'Vault incomplete', 'This vault has not finished uploading.');
      return;
    }

    const dlToken = generateOpaqueToken();
    downloadTokens.set(dlToken, {
      kind: 'manifest',
      vaultId,
      expiresAtMs: Date.now() + TOKEN_TTL_MS,
    });

    res.json({
      vaultId: vault.id,
      salt: vault.salt,
      manifestIv: vault.manifestIv,
      manifestVersion: vault.manifestVersion,
      manifestDownloadUrl: `/api/blob/download/${dlToken}`,
      totalBytes: vault.totalBytes,
      expiresAt: vault.expiresAt,
      createdAt: vault.createdAt,
    });
  });

  app.post('/api/vaults/:id/files/presign', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`presign:${ip}`, 120, 15 * 60 * 1000)) {
      sendProblem(req, res, 429, 'rate-limited', 'Too many requests', 'Please wait before uploading more files.');
      return;
    }

    const vaultId = String(req.params.id ?? '');
    if (!VAULT_ID_REGEX.test(vaultId)) {
      sendProblem(req, res, 404, 'vault-not-found', 'Vault not found', 'Vault does not exist.');
      return;
    }

    const vault = vaults.get(vaultId);
    if (!vault || isExpired(vault.expiresAt)) {
      if (vault) purgeVault(vaultId);
      sendProblem(req, res, 404, 'vault-not-found', 'Vault not found', 'This vault does not exist or has expired.');
      return;
    }

    if (!verifyEditToken(req.header('X-Edit-Token'), vault.editTokenHash)) {
      sendProblem(req, res, 403, 'forbidden', 'Unauthorized edit token', 'Valid vault authorization is required to upload files.');
      return;
    }

    const parsed = presignFileRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      sendProblem(
        req,
        res,
        400,
        'invalid-request',
        'Invalid file upload request',
        parsed.error.issues[0]?.message ?? 'Request failed validation.'
      );
      return;
    }

    const vaultFiles = filesByVault.get(vaultId) ?? new Map<string, StoredFileMeta>();
    filesByVault.set(vaultId, vaultFiles);

    const existingFile = vaultFiles.get(parsed.data.fileId);
    if (existingFile && existingFile.status === 'committed') {
      sendProblem(
        req,
        res,
        409,
        'file-exists',
        'File ID already exists',
        'Use a new file identifier when uploading or replacing a file.'
      );
      return;
    }

    let projectedBytes = parsed.data.sizeBytes;
    for (const [existingId, meta] of vaultFiles.entries()) {
      if (existingId === parsed.data.fileId) continue;
      if (meta.status === 'committed') {
        projectedBytes += meta.sizeBytes;
      }
    }

    if (projectedBytes > MAX_VAULT_BYTES) {
      sendProblem(
        req,
        res,
        413,
        'quota-exceeded',
        'Vault storage limit reached',
        'Uploading this file would exceed the 250 MB vault storage limit.'
      );
      return;
    }

    vaultFiles.set(parsed.data.fileId, {
      id: parsed.data.fileId,
      vaultId,
      sizeBytes: parsed.data.sizeBytes,
      status: 'pending',
      createdAt: new Date().toISOString(),
    });

    const uploadToken = generateOpaqueToken();
    uploadTokens.set(uploadToken, {
      kind: 'file',
      vaultId,
      fileId: parsed.data.fileId,
      expectedSizeBytes: parsed.data.sizeBytes,
      expiresAtMs: Date.now() + TOKEN_TTL_MS,
      used: false,
    });

    res.status(201).json({
      fileId: parsed.data.fileId,
      uploadUrl: `/api/blob/upload/${uploadToken}`,
      maxBytes: MAX_ENCRYPTED_FILE_BYTES,
    });
  });

  app.put('/api/vaults/:id/manifest', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`manifest:${ip}`, 120, 15 * 60 * 1000)) {
      sendProblem(req, res, 429, 'rate-limited', 'Too many requests', 'Please wait before updating the manifest again.');
      return;
    }

    const vaultId = String(req.params.id ?? '');
    if (!VAULT_ID_REGEX.test(vaultId)) {
      sendProblem(req, res, 404, 'vault-not-found', 'Vault not found', 'Vault does not exist.');
      return;
    }

    const vault = vaults.get(vaultId);
    if (!vault || isExpired(vault.expiresAt)) {
      if (vault) purgeVault(vaultId);
      sendProblem(req, res, 404, 'vault-not-found', 'Vault not found', 'This vault does not exist or has expired.');
      return;
    }

    if (!verifyEditToken(req.header('X-Edit-Token'), vault.editTokenHash)) {
      sendProblem(req, res, 403, 'forbidden', 'Unauthorized edit token', 'Valid vault authorization is required to update the manifest.');
      return;
    }

    const parsed = commitManifestRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      sendProblem(
        req,
        res,
        400,
        'invalid-request',
        'Invalid manifest update',
        parsed.error.issues[0]?.message ?? 'Request failed validation.'
      );
      return;
    }

    if (vault.manifestVersion !== parsed.data.expectedVersion) {
      sendProblem(
        req,
        res,
        409,
        'version-conflict',
        'Vault was modified elsewhere',
        'Reload the vault to fetch the latest file list before saving changes.'
      );
      return;
    }

    const vaultFiles = filesByVault.get(vaultId);
    const removedSet = new Set(parsed.data.removedFileIds);
    const committedSet = new Set(parsed.data.committedFileIds);
    let projectedTotal = 0;
    if (vaultFiles) {
      for (const [fId, meta] of vaultFiles.entries()) {
        if (removedSet.has(fId)) continue;
        const willBeCommitted =
          meta.status === 'committed' || (committedSet.has(fId) && blobs.has(fileBlobKey(vaultId, fId)));
        if (willBeCommitted) {
          projectedTotal += meta.sizeBytes;
        }
      }
    }

    if (projectedTotal > MAX_VAULT_BYTES) {
      sendProblem(
        req,
        res,
        413,
        'quota-exceeded',
        'Vault storage limit reached',
        'Total encrypted size exceeds the 250 MB limit.'
      );
      return;
    }

    const uploadToken = generateOpaqueToken();
    uploadTokens.set(uploadToken, {
      kind: 'manifest',
      vaultId,
      manifestIv: parsed.data.manifestIv,
      baseVersion: parsed.data.expectedVersion,
      committedFileIds: parsed.data.committedFileIds,
      removedFileIds: parsed.data.removedFileIds,
      isInitialManifest: false,
      expiresAtMs: Date.now() + TOKEN_TTL_MS,
      used: false,
    });

    res.json({
      manifestUploadUrl: `/api/blob/upload/${uploadToken}`,
      manifestVersion: vault.manifestVersion + 1,
      totalBytes: projectedTotal,
    });
  });

  app.get('/api/vaults/:id/files/:fileId', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`file-dl:${ip}`, 240, 15 * 60 * 1000)) {
      sendProblem(req, res, 429, 'rate-limited', 'Too many requests', 'Please wait before requesting more downloads.');
      return;
    }

    const vaultId = String(req.params.id ?? '');
    const fileId = String(req.params.fileId ?? '');
    if (!VAULT_ID_REGEX.test(vaultId) || !FILE_ID_REGEX.test(fileId)) {
      sendProblem(req, res, 404, 'file-not-found', 'File not found', 'The requested encrypted file was not found.');
      return;
    }

    const vault = vaults.get(vaultId);
    if (!vault || isExpired(vault.expiresAt)) {
      if (vault) purgeVault(vaultId);
      sendProblem(req, res, 404, 'vault-not-found', 'Vault not found', 'This vault does not exist or has expired.');
      return;
    }

    const meta = filesByVault.get(vaultId)?.get(fileId);
    if (!meta || meta.status !== 'committed' || !blobs.has(fileBlobKey(vaultId, fileId))) {
      sendProblem(req, res, 404, 'file-not-found', 'File not found', 'The requested encrypted file was not found.');
      return;
    }

    const dlToken = generateOpaqueToken();
    downloadTokens.set(dlToken, {
      kind: 'file',
      vaultId,
      fileId,
      expiresAtMs: Date.now() + TOKEN_TTL_MS,
    });

    res.json({
      fileId: meta.id,
      downloadUrl: `/api/blob/download/${dlToken}`,
      sizeBytes: meta.sizeBytes,
    });
  });

  app.delete('/api/vaults/:id/files/:fileId', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`file-delete:${ip}`, 60, 15 * 60 * 1000)) {
      sendProblem(req, res, 429, 'rate-limited', 'Too many requests', 'Please wait before deleting more files.');
      return;
    }

    const vaultId = String(req.params.id ?? '');
    const fileId = String(req.params.fileId ?? '');
    if (!VAULT_ID_REGEX.test(vaultId) || !FILE_ID_REGEX.test(fileId)) {
      sendProblem(req, res, 404, 'file-not-found', 'File not found', 'File does not exist.');
      return;
    }

    const vault = vaults.get(vaultId);
    if (!vault || isExpired(vault.expiresAt)) {
      if (vault) purgeVault(vaultId);
      sendProblem(req, res, 404, 'vault-not-found', 'Vault not found', 'This vault does not exist or has expired.');
      return;
    }

    if (!verifyEditToken(req.header('X-Edit-Token'), vault.editTokenHash)) {
      sendProblem(req, res, 403, 'forbidden', 'Unauthorized edit token', 'Valid vault authorization is required to delete files.');
      return;
    }

    const rawExpectedVersion =
      req.query.expectedVersion ?? (req.body as { expectedVersion?: unknown } | undefined)?.expectedVersion;
    const expectedVersion =
      typeof rawExpectedVersion === 'number'
        ? rawExpectedVersion
        : typeof rawExpectedVersion === 'string' && /^\d+$/.test(rawExpectedVersion)
          ? Number(rawExpectedVersion)
          : NaN;
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
      sendProblem(
        req,
        res,
        400,
        'invalid-request',
        'Missing expectedVersion',
        'Provide expectedVersion to safely delete a file with optimistic locking.'
      );
      return;
    }
    if (vault.manifestVersion !== expectedVersion) {
      sendProblem(
        req,
        res,
        409,
        'version-conflict',
        'Vault was modified elsewhere',
        'Reload the vault to fetch the latest file list before deleting files.'
      );
      return;
    }

    const vaultFiles = filesByVault.get(vaultId);
    const existed = vaultFiles?.delete(fileId) ?? false;
    const blobExisted = blobs.delete(fileBlobKey(vaultId, fileId));
    if (!existed && !blobExisted) {
      sendProblem(req, res, 404, 'file-not-found', 'File not found', 'File does not exist.');
      return;
    }
    vault.totalBytes = recalcTotalBytes(vaultId);
    vault.manifestVersion += 1;

    res.status(204).end();
  });

  app.delete('/api/vaults/:id', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`vault-delete:${ip}`, 30, 15 * 60 * 1000)) {
      sendProblem(req, res, 429, 'rate-limited', 'Too many requests', 'Please wait before deleting another vault.');
      return;
    }

    const vaultId = String(req.params.id ?? '');
    if (!VAULT_ID_REGEX.test(vaultId)) {
      sendProblem(req, res, 404, 'vault-not-found', 'Vault not found', 'Vault does not exist.');
      return;
    }

    const vault = vaults.get(vaultId);
    if (!vault) {
      sendProblem(req, res, 404, 'vault-not-found', 'Vault not found', 'This vault does not exist or has already been deleted.');
      return;
    }

    if (!verifyEditToken(req.header('X-Edit-Token'), vault.editTokenHash)) {
      sendProblem(req, res, 403, 'forbidden', 'Unauthorized edit token', 'Valid vault authorization is required to delete this vault.');
      return;
    }

    purgeVault(vaultId);
    res.status(204).end();
  });

  app.post('/api/vaults/:id/report', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`report:${ip}`, 10, 60 * 60 * 1000)) {
      sendProblem(req, res, 429, 'rate-limited', 'Too many reports', 'Please wait before submitting another report.');
      return;
    }

    const vaultId = String(req.params.id ?? '');
    const vault = VAULT_ID_REGEX.test(vaultId) ? vaults.get(vaultId) : undefined;
    if (!vault || isExpired(vault.expiresAt)) {
      if (vault) purgeVault(vaultId);
      sendProblem(req, res, 404, 'vault-not-found', 'Vault not found', 'Vault does not exist.');
      return;
    }

    const parsed = reportVaultRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      sendProblem(
        req,
        res,
        400,
        'invalid-request',
        'Invalid report',
        parsed.error.issues[0]?.message ?? 'Report failed validation.'
      );
      return;
    }

    abuseReports.push({
      id: crypto.randomUUID(),
      vaultId,
      reason: parsed.data.reason,
      note: parsed.data.note,
      createdAt: new Date().toISOString(),
    });

    res.status(201).json({ ok: true });
  });

  app.delete('/api/admin/vaults/:id', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`admin-delete:${ip}`, 10, 15 * 60 * 1000)) {
      sendProblem(req, res, 429, 'rate-limited', 'Too many requests', 'Please wait before trying again.');
      return;
    }

    const configuredKey = process.env.ADMIN_API_KEY?.trim();
    if (!configuredKey) {
      sendProblem(req, res, 503, 'admin-unconfigured', 'Admin endpoint disabled', 'ADMIN_API_KEY is not configured on the server.');
      return;
    }

    const auth = req.header('Authorization') ?? '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const expectedHash = sha256Hex(configuredKey);
    const providedHash = sha256Hex(token);
    if (!token || !constantTimeHexEqual(providedHash, expectedHash)) {
      sendProblem(req, res, 401, 'unauthorized', 'Unauthorized', 'Invalid admin credentials.');
      return;
    }

    const vaultId = String(req.params.id ?? '');
    if (!VAULT_ID_REGEX.test(vaultId) || !purgeVault(vaultId)) {
      sendProblem(req, res, 404, 'vault-not-found', 'Vault not found', 'Vault does not exist.');
      return;
    }

    res.status(204).end();
  });

  // Unknown API route returns RFC 7807 404
  app.use('/api', (req: Request, res: Response) => {
    sendProblem(req, res, 404, 'not-found', 'Endpoint not found', `No API route matches ${req.method} ${redactPath(req.originalUrl)}.`);
  });

  // Error handler for malformed JSON / oversized payloads
  app.use((err: Error & { status?: number; type?: string }, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (err.type === 'entity.too.large') {
      sendProblem(req, res, 413, 'payload-too-large', 'Payload too large', 'Uploaded payload exceeds allowed size limits.');
      return;
    }
    if (err.type === 'entity.parse.failed') {
      sendProblem(req, res, 400, 'invalid-json', 'Invalid JSON', 'Request body must be valid JSON.');
      return;
    }
    console.error(
      JSON.stringify({
        level: 'error',
        requestId: res.locals.requestId ?? null,
        message: err.message,
        ts: new Date().toISOString(),
      })
    );
    sendProblem(req, res, 500, 'internal-error', 'Server error', 'An unexpected error occurred.');
  });

  if (options?.mountStaticOrVite !== false) {
    if (isProd) {
      const distDir = path.resolve(process.cwd(), 'dist');
      app.use(express.static(distDir, { extensions: ['html'] }));
      app.get('/v/*', (_req: Request, res: Response) => {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        const vaultShell = path.join(distDir, 'vault.html');
        res.status(200).sendFile(fs.existsSync(vaultShell) ? vaultShell : path.join(distDir, 'index.html'));
      });
      app.get('*', (_req: Request, res: Response) => {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        const notFoundPage = path.join(distDir, '404.html');
        res.status(404).sendFile(fs.existsSync(notFoundPage) ? notFoundPage : path.join(distDir, 'index.html'));
      });
    } else {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true, allowedHosts: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
      app.use('*', async (req: Request, res: Response, next: NextFunction) => {
        try {
          const indexPath = path.resolve(process.cwd(), 'index.html');
          const template = fs.readFileSync(indexPath, 'utf-8');
          const html = await vite.transformIndexHtml(req.originalUrl, template);
          res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
        } catch (e) {
          vite.ssrFixStacktrace(e as Error);
          next(e);
        }
      });
    }
  }

  if (options?.listen !== false) {
    const server = app.listen(PORT, HOST, () => {
      console.log(JSON.stringify({ level: 'info', event: 'server_started', port: PORT, host: HOST }));
    });
    const shutdown = (signal: string) => {
      console.log(JSON.stringify({ level: 'info', event: 'server_shutdown', signal }));
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(1), 5000).unref();
    };
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  }

  return app;
}

const isMainModule =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  createApp().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
