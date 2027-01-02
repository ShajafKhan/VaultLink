import {
  type AccessVaultResponse,
  accessVaultResponseSchema,
  type AppConfigResponse,
  type AuthSessionResponse,
  type CommitManifestResponse,
  type CreateVaultResponse,
  type DashboardVaultSummary,
  type DashboardVaultsResponse,
  type FileDownloadUrlResponse,
  type PasskeySummary,
  type PresignFileResponse,
  type ProblemDetails,
  type ReportReason,
  type TtlDays,
  type VaultAccessMode,
} from '../shared/schemas';

export class ApiError extends Error {
  readonly status: number;
  readonly type: string;
  readonly title: string;
  readonly requestId?: string;

  constructor(problem: Partial<ProblemDetails> & { status: number; detail: string }) {
    super(problem.detail);
    this.name = 'ApiError';
    this.status = problem.status;
    this.type = problem.type ?? 'about:blank';
    this.title = problem.title ?? `Request failed (${problem.status})`;
    this.requestId = problem.requestId;
  }
}

const DEFAULT_TIMEOUT_MS = 20_000;
const BLOB_TIMEOUT_MS = 120_000;

async function parseErrorResponse(res: Response): Promise<ApiError> {
  const contentType = res.headers.get('content-type') ?? '';
  if (contentType.includes('json')) {
    try {
      const data = (await res.json()) as Partial<ProblemDetails> & { error?: string };
      return new ApiError({
        status: res.status,
        type: data.type,
        title: data.title ?? res.statusText,
        detail: data.detail ?? data.error ?? `Request failed with status ${res.status}.`,
        requestId: data.requestId,
      });
    } catch {
      // fall through
    }
  }
  return new ApiError({
    status: res.status,
    title: res.statusText || 'Request failed',
    detail: `Request failed with status ${res.status}.`,
  });
}

const PRODUCTION_API_BASE_URL = 'https://vaultlink-api.vaultlink.workers.dev';

function getApiBaseUrl(): string {
  const fromEnv = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');
  if (fromEnv) return fromEnv;
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'vaultlink-app.pages.dev' || host.endsWith('.vaultlink-app.pages.dev')) {
      return PRODUCTION_API_BASE_URL;
    }
  }
  return '';
}

function resolveApiUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) {
    return url;
  }
  const base = getApiBaseUrl();
  if (!base) {
    return url;
  }
  return `${base}${url.startsWith('/') ? url : `/${url}`}`;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(resolveApiUrl(url), { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError({
        status: 408,
        title: 'Request timed out',
        detail: 'The server took too long to respond. Please try again.',
      });
    }
    throw new ApiError({
      status: 0,
      title: 'Network error',
      detail: 'Unable to reach the server. Check your connection and try again.',
    });
  } finally {
    globalThis.clearTimeout(timer);
  }
}

async function requestJson<T>(
  url: string,
  init: RequestInit = {},
  options: { timeoutMs?: number; retries?: number } = {}
): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  const isIdempotentGet = method === 'GET';
  const maxRetries = isIdempotentGet ? (options.retries ?? 2) : 0;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  let attempt = 0;
  while (true) {
    try {
      const res = await fetchWithTimeout(
        url,
        {
          ...init,
          credentials: init.credentials ?? 'include',
          headers: {
            Accept: 'application/json',
            ...(init.body ? { 'Content-Type': 'application/json' } : {}),
            ...(init.headers ?? {}),
          },
        },
        timeoutMs
      );
      if (!res.ok) {
        if (isIdempotentGet && res.status >= 500 && attempt < maxRetries) {
          attempt++;
          const jitter = Math.random() * 120;
          await new Promise((r) => globalThis.setTimeout(r, 250 * 2 ** (attempt - 1) + jitter));
          continue;
        }
        throw await parseErrorResponse(res);
      }
      return (await res.json()) as T;
    } catch (err) {
      if (isIdempotentGet && err instanceof ApiError && err.status === 0 && attempt < maxRetries) {
        attempt++;
        const jitter = Math.random() * 120;
        await new Promise((r) => globalThis.setTimeout(r, 250 * 2 ** (attempt - 1) + jitter));
        continue;
      }
      throw err;
    }
  }
}

export interface HealthStatusResponse {
  status: string;
  d1?: string;
  r2?: string;
  timestamp?: string;
}

export async function getHealthStatus(): Promise<HealthStatusResponse> {
  return requestJson<HealthStatusResponse>('/health', {}, { retries: 0, timeoutMs: 10_000 });
}

export async function getAppConfig(): Promise<AppConfigResponse> {
  return requestJson<AppConfigResponse>('/api/config');
}

export function getGoogleLoginUrl(): string {
  return resolveApiUrl('/api/auth/google');
}

export function getGitHubLoginUrl(): string {
  return resolveApiUrl('/api/auth/github');
}

export async function requestEmailMagicLink(email: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>('/api/auth/email/request', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export async function getPasskeyLoginOptions(): Promise<{
  challengeId: string;
  options: Record<string, unknown>;
}> {
  return requestJson<{ challengeId: string; options: Record<string, unknown> }>(
    '/api/auth/passkeys/login/options',
    { method: 'POST' }
  );
}

export async function verifyPasskeyLogin(
  challengeId: string,
  response: Record<string, unknown>
): Promise<AuthSessionResponse> {
  return requestJson<AuthSessionResponse>('/api/auth/passkeys/login/verify', {
    method: 'POST',
    body: JSON.stringify({ challengeId, response }),
  });
}

export async function getPasskeyRegistrationOptions(): Promise<{
  challengeId: string;
  options: Record<string, unknown>;
}> {
  return requestJson<{ challengeId: string; options: Record<string, unknown> }>(
    '/api/auth/passkeys/register/options',
    { method: 'POST' }
  );
}

export async function verifyPasskeyRegistration(
  challengeId: string,
  response: Record<string, unknown>,
  label: string
): Promise<{ passkey: PasskeySummary }> {
  return requestJson<{ passkey: PasskeySummary }>('/api/auth/passkeys/register/verify', {
    method: 'POST',
    body: JSON.stringify({ challengeId, response, label }),
  });
}

export async function listPasskeys(): Promise<{ passkeys: PasskeySummary[] }> {
  return requestJson<{ passkeys: PasskeySummary[] }>('/api/auth/passkeys');
}

export async function deletePasskey(credentialId: string): Promise<void> {
  const res = await fetchWithTimeout(
    `/api/auth/passkeys/${encodeURIComponent(credentialId)}`,
    {
      method: 'DELETE',
      credentials: 'include',
    },
    DEFAULT_TIMEOUT_MS
  );
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
}

export async function getAuthSession(): Promise<AuthSessionResponse> {
  return requestJson<AuthSessionResponse>('/api/auth/me', {}, { retries: 0 });
}

export async function logout(): Promise<void> {
  const res = await fetchWithTimeout(
    '/api/auth/logout',
    {
      method: 'POST',
      credentials: 'include',
    },
    DEFAULT_TIMEOUT_MS
  );
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
}

export async function getDashboardVaults(): Promise<DashboardVaultsResponse> {
  return requestJson<DashboardVaultsResponse>('/api/dashboard/vaults');
}

export async function linkVaultToAccount(
  vaultId: string,
  editTokenHex: string
): Promise<{ vault: DashboardVaultSummary }> {
  return requestJson<{ vault: DashboardVaultSummary }>(
    `/api/dashboard/vaults/${encodeURIComponent(vaultId)}/link`,
    {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-Edit-Token': editTokenHex },
    }
  );
}

export async function updateVaultAccess(
  vaultId: string,
  payload: { accessMode: VaultAccessMode; allowedEmails: string[] }
): Promise<{ vault: DashboardVaultSummary }> {
  return requestJson<{ vault: DashboardVaultSummary }>(
    `/api/dashboard/vaults/${encodeURIComponent(vaultId)}/access`,
    {
      method: 'PATCH',
      credentials: 'include',
      body: JSON.stringify(payload),
    }
  );
}

export async function deleteOwnedVault(vaultId: string): Promise<void> {
  const res = await fetchWithTimeout(
    `/api/vaults/${encodeURIComponent(vaultId)}`,
    {
      method: 'DELETE',
      credentials: 'include',
    },
    DEFAULT_TIMEOUT_MS
  );
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
}

export async function createVault(payload: {
  salt: string;
  manifestIv: string;
  editTokenHash: string;
  ttlDays?: TtlDays;
  expiresAt?: string;
  neverExpire?: boolean;
  accessMode?: VaultAccessMode;
  allowedEmails?: string[];
  customSlug?: string;
  turnstileToken?: string;
}): Promise<CreateVaultResponse> {
  return requestJson<CreateVaultResponse>('/api/vaults', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function accessVault(
  vaultId: string,
  turnstileToken?: string
): Promise<AccessVaultResponse> {
  const data = await requestJson<unknown>(
    `/api/vaults/${encodeURIComponent(vaultId)}/access`,
    {
      method: 'POST',
      body: JSON.stringify(turnstileToken ? { turnstileToken } : {}),
    }
  );
  const parsed = accessVaultResponseSchema.safeParse(data);
  if (!parsed.success) {
    throw new ApiError({
      status: 502,
      title: 'Invalid vault metadata',
      detail: 'Server returned malformed vault metadata.',
    });
  }
  return parsed.data;
}

export async function presignFileUpload(
  vaultId: string,
  editTokenHex: string,
  payload: { fileId: string; sizeBytes: number }
): Promise<PresignFileResponse> {
  return requestJson<PresignFileResponse>(
    `/api/vaults/${encodeURIComponent(vaultId)}/files/presign`,
    {
      method: 'POST',
      headers: { 'X-Edit-Token': editTokenHex },
      body: JSON.stringify(payload),
    }
  );
}

export async function commitManifest(
  vaultId: string,
  editTokenHex: string,
  payload: {
    expectedVersion: number;
    manifestIv: string;
    committedFileIds: string[];
    removedFileIds?: string[];
  }
): Promise<CommitManifestResponse> {
  return requestJson<CommitManifestResponse>(
    `/api/vaults/${encodeURIComponent(vaultId)}/manifest`,
    {
      method: 'PUT',
      headers: { 'X-Edit-Token': editTokenHex },
      body: JSON.stringify(payload),
    }
  );
}

export async function getFileDownloadUrl(
  vaultId: string,
  fileId: string
): Promise<FileDownloadUrlResponse> {
  return requestJson<FileDownloadUrlResponse>(
    `/api/vaults/${encodeURIComponent(vaultId)}/files/${encodeURIComponent(fileId)}`
  );
}

export async function deleteVaultFile(
  vaultId: string,
  fileId: string,
  editTokenHex: string,
  expectedVersion: number
): Promise<void> {
  const res = await fetchWithTimeout(
    `/api/vaults/${encodeURIComponent(vaultId)}/files/${encodeURIComponent(fileId)}?expectedVersion=${encodeURIComponent(String(expectedVersion))}`,
    {
      method: 'DELETE',
      headers: { 'X-Edit-Token': editTokenHex },
    },
    DEFAULT_TIMEOUT_MS
  );
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
}

export async function deleteVault(vaultId: string, editTokenHex: string): Promise<void> {
  const res = await fetchWithTimeout(
    `/api/vaults/${encodeURIComponent(vaultId)}`,
    {
      method: 'DELETE',
      headers: { 'X-Edit-Token': editTokenHex },
    },
    DEFAULT_TIMEOUT_MS
  );
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
}

export async function reportVault(
  vaultId: string,
  payload: { reason: ReportReason; note?: string }
): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(`/api/vaults/${encodeURIComponent(vaultId)}/report`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function uploadEncryptedBlob(
  url: string,
  data: ArrayBuffer
): Promise<{ manifestVersion?: number; totalBytes?: number }> {
  const res = await fetchWithTimeout(
    url,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: data,
    },
    BLOB_TIMEOUT_MS
  );
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
  const contentType = res.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    return (await res.json()) as { manifestVersion?: number; totalBytes?: number };
  }
  return {};
}

export async function downloadEncryptedBlob(url: string): Promise<ArrayBuffer> {
  let attempt = 0;
  while (true) {
    try {
      const res = await fetchWithTimeout(
        url,
        {
          method: 'GET',
          headers: { Accept: 'application/octet-stream' },
        },
        BLOB_TIMEOUT_MS
      );
      if (!res.ok) {
        if (res.status >= 500 && attempt < 2) {
          attempt++;
          await new Promise((r) => globalThis.setTimeout(r, 250 * 2 ** (attempt - 1)));
          continue;
        }
        throw await parseErrorResponse(res);
      }
      return await res.arrayBuffer();
    } catch (err) {
      if (err instanceof ApiError && err.status === 0 && attempt < 2) {
        attempt++;
        await new Promise((r) => globalThis.setTimeout(r, 250 * 2 ** (attempt - 1)));
        continue;
      }
      throw err;
    }
  }
}
