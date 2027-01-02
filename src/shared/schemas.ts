import { z } from 'zod';

export const MAX_FILE_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_VAULT_BYTES = 250 * 1024 * 1024; // 250 MB
export const GCM_TAG_OVERHEAD_BYTES = 16;
export const MAX_ENCRYPTED_FILE_BYTES = MAX_FILE_BYTES + GCM_TAG_OVERHEAD_BYTES;
export const MAX_MANIFEST_BYTES = 4 * 1024 * 1024; // 4 MB safety cap

export const ALLOWED_TTL_DAYS = [1, 7, 30, 90, 360] as const;
export type TtlDays = (typeof ALLOWED_TTL_DAYS)[number];
export const DEFAULT_TTL_DAYS: TtlDays = 30;
export const MAX_CUSTOM_TTL_DAYS = 360;
export const NEVER_EXPIRE_ISO = '9999-12-31T23:59:59.000Z';

export function isNeverExpire(expiresAt: string): boolean {
  if (expiresAt === NEVER_EXPIRE_ISO) return true;
  const ms = Date.parse(expiresAt);
  return !Number.isNaN(ms) && ms >= Date.UTC(9000, 0, 1);
}

export const VAULT_ACCESS_MODES = ['guest', 'account', 'owner'] as const;
export type VaultAccessMode = (typeof VAULT_ACCESS_MODES)[number];
export const vaultAccessModeSchema = z.enum(VAULT_ACCESS_MODES);
export const MAX_ALLOWED_EMAILS = 50;

export const allowedEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Enter a valid email address.')
  .max(254);

export function formatAccessModeLabel(mode: VaultAccessMode): string {
  if (mode === 'account') return 'Account needed';
  if (mode === 'owner') return 'Owner only';
  return 'Guest';
}

export function formatTtlLabel(days: TtlDays): string {
  return days === 1 ? '24 hours' : `${days} days`;
}

export const MIN_PASSPHRASE_LENGTH = 8;
export const PBKDF2_ITERATIONS = 600_000;
export const CANARY_VALUE = 'vaultlink:ok';
export const HKDF_ENC_INFO = 'vaultlink-enc-v1';
export const HKDF_EDIT_INFO = 'vaultlink-edit-v1';

export const CUSTOM_SLUG_MIN_LENGTH = 6;
export const CUSTOM_SLUG_MAX_LENGTH = 48;
export const CUSTOM_SLUG_REGEX = /^[a-z0-9][a-z0-9-]{4,46}[a-z0-9]$/;
export const RESERVED_VAULT_SLUGS = new Set([
  'admin',
  'api',
  'dashboard',
  'forgot-password',
  'health',
  'home',
  'login',
  'logout',
  'new',
  'privacy',
  'register',
  'reset-password',
  'settings',
  'signup',
  'terms',
  'upload',
  'vault',
  'vaults',
]);

export function slugifyFolderName(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, CUSTOM_SLUG_MAX_LENGTH)
    .replace(/-+$/g, '');
  return cleaned;
}

export const VAULT_ID_REGEX = /^([A-Za-z0-9_-]{10}|[a-z0-9][a-z0-9-]{4,46}[a-z0-9])$/;
export const FILE_ID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const EDIT_TOKEN_HEX_REGEX = /^[0-9a-f]{64}$/i;
export const BASE64_16_BYTES_REGEX = /^[A-Za-z0-9+/]{22}==$/;
export const BASE64_12_BYTES_REGEX = /^[A-Za-z0-9+/]{16}$/;

export const customSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    CUSTOM_SLUG_REGEX,
    `Custom URL must be ${CUSTOM_SLUG_MIN_LENGTH}-${CUSTOM_SLUG_MAX_LENGTH} lowercase letters, numbers, or hyphens.`
  )
  .refine((slug) => !slug.includes('--'), 'Custom URL cannot contain consecutive hyphens.')
  .refine((slug) => !RESERVED_VAULT_SLUGS.has(slug), 'This custom URL is reserved.');

export const createVaultRequestSchema = z
  .object({
    salt: z.string().regex(BASE64_16_BYTES_REGEX, 'Salt must be base64-encoded 16 bytes.'),
    manifestIv: z.string().regex(BASE64_12_BYTES_REGEX, 'Manifest IV must be base64-encoded 12 bytes.'),
    editTokenHash: z.string().regex(EDIT_TOKEN_HEX_REGEX, 'Edit token hash must be SHA-256 hex.'),
    ttlDays: z
      .union([z.literal(1), z.literal(7), z.literal(30), z.literal(90), z.literal(360)])
      .optional(),
    expiresAt: z.string().datetime({ offset: true }).optional(),
    neverExpire: z.boolean().optional(),
    accessMode: vaultAccessModeSchema.optional(),
    allowedEmails: z.array(allowedEmailSchema).max(MAX_ALLOWED_EMAILS).optional(),
    customSlug: customSlugSchema.optional(),
    turnstileToken: z.string().max(4096).optional(),
  })
  .refine(
    (data) => data.neverExpire === true || Boolean(data.expiresAt) || data.ttlDays !== undefined,
    { message: 'Choose an expiration duration or custom date.' }
  );

export const updateVaultAccessRequestSchema = z.object({
  accessMode: vaultAccessModeSchema,
  allowedEmails: z.array(allowedEmailSchema).max(MAX_ALLOWED_EMAILS).default([]),
});

export const accessVaultRequestSchema = z.object({
  turnstileToken: z.string().max(4096).optional(),
});

export const presignFileRequestSchema = z.object({
  fileId: z.string().regex(FILE_ID_REGEX, 'File ID must be a UUID v4.'),
  sizeBytes: z
    .number()
    .int()
    .min(1, 'File cannot be empty.')
    .max(MAX_ENCRYPTED_FILE_BYTES, 'File exceeds the 50 MB limit.'),
});

export const commitManifestRequestSchema = z.object({
  expectedVersion: z.number().int().min(1),
  manifestIv: z.string().regex(BASE64_12_BYTES_REGEX, 'Manifest IV must be base64-encoded 12 bytes.'),
  committedFileIds: z.array(z.string().regex(FILE_ID_REGEX)).max(2000).default([]),
  removedFileIds: z.array(z.string().regex(FILE_ID_REGEX)).max(2000).default([]),
});

export const reportVaultReasonValues = [
  'malware',
  'illegal_content',
  'harassment',
  'phishing',
  'other',
] as const;

export type ReportReason = (typeof reportVaultReasonValues)[number];

export const reportVaultRequestSchema = z.object({
  reason: z.enum(reportVaultReasonValues),
  note: z.string().trim().max(500).optional(),
});

export const RECENTLY_DELETED_RETENTION_DAYS = 30;
export const RECENTLY_DELETED_RETENTION_MS = RECENTLY_DELETED_RETENTION_DAYS * 24 * 60 * 60 * 1000;
export const MAX_VAULT_ACTIVITY_ENTRIES = 300;
export const MAX_VAULT_FOLDERS = 500;

export const vaultActivityActionValues = [
  'vault_created',
  'vault_unlocked',
  'file_uploaded',
  'file_created',
  'file_renamed',
  'file_moved',
  'file_replaced',
  'file_deleted',
  'file_restored',
  'file_purged',
  'folder_created',
  'folder_renamed',
  'title_updated',
  'note_updated',
  'link_copied',
  'share_opened',
  'trash_emptied',
  'manifest_reloaded',
] as const;

export type VaultActivityAction = (typeof vaultActivityActionValues)[number];

export const vaultActivityEntrySchema = z.object({
  id: z.string().min(1).max(64),
  action: z.enum(vaultActivityActionValues),
  at: z.string().min(1).max(64),
  target: z.string().max(255).optional(),
  detail: z.string().max(200).optional(),
});

export type VaultActivityEntry = z.infer<typeof vaultActivityEntrySchema>;

export const manifestFileEntrySchema = z.object({
  id: z.string().regex(FILE_ID_REGEX),
  name: z.string().min(1).max(255),
  mimeType: z.string().min(1).max(160),
  size: z.number().int().min(0).max(MAX_FILE_BYTES),
  iv: z.string().regex(BASE64_12_BYTES_REGEX),
  uploadedAt: z.string().min(1).max(64),
  folder: z.string().max(255).optional(),
  deletedAt: z.string().max(64).optional(),
});

export type ManifestFileEntry = z.infer<typeof manifestFileEntrySchema>;

export const MAX_NOTE_CHARS = 50_000;

export const vaultManifestSchema = z.object({
  version: z.literal(1),
  canary: z.literal(CANARY_VALUE),
  vaultName: z.string().trim().min(1).max(120),
  note: z.string().max(MAX_NOTE_CHARS).optional(),
  files: z.array(manifestFileEntrySchema).max(2000),
  folders: z.array(z.string().min(1).max(255)).max(MAX_VAULT_FOLDERS).optional(),
  activityLog: z.array(vaultActivityEntrySchema).max(MAX_VAULT_ACTIVITY_ENTRIES).optional(),
});

export type VaultManifest = z.infer<typeof vaultManifestSchema>;

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance: string;
  requestId: string;
}

export interface CreateVaultResponse {
  vaultId: string;
  manifestUploadUrl: string;
  manifestVersion: number;
  expiresAt: string;
  accessMode?: VaultAccessMode;
}

export interface AccessVaultResponse {
  vaultId: string;
  salt: string;
  manifestIv: string;
  manifestVersion: number;
  manifestDownloadUrl: string;
  totalBytes: number;
  expiresAt: string;
  createdAt: string;
  accessMode?: VaultAccessMode;
}

export const accessVaultResponseSchema = z.object({
  vaultId: z.string().regex(VAULT_ID_REGEX),
  salt: z.string().regex(BASE64_16_BYTES_REGEX),
  manifestIv: z.string().regex(BASE64_12_BYTES_REGEX),
  manifestVersion: z.number().int().min(1),
  manifestDownloadUrl: z.string().min(1),
  totalBytes: z.number().int().min(0),
  expiresAt: z.string().min(1),
  createdAt: z.string().min(1),
  accessMode: vaultAccessModeSchema.optional(),
});

export interface PresignFileResponse {
  fileId: string;
  uploadUrl: string;
  maxBytes: number;
}

export interface CommitManifestResponse {
  manifestUploadUrl: string;
  manifestVersion: number;
  totalBytes: number;
}

export interface FileDownloadUrlResponse {
  fileId: string;
  downloadUrl: string;
  sizeBytes: number;
}

export interface AppConfigResponse {
  turnstileEnabled: boolean;
  turnstileSiteKey: string | null;
  googleOAuthEnabled: boolean;
  githubOAuthEnabled?: boolean;
  emailAuthEnabled?: boolean;
  passkeysEnabled?: boolean;
  maxFileBytes: number;
  maxVaultBytes: number;
}

export type AuthProvider = 'google' | 'github' | 'email' | 'passkey';

export const emailMagicLinkRequestSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address.').max(254),
});

export const passkeyLabelSchema = z.object({
  label: z.string().trim().min(1, 'Enter a label for this passkey.').max(64),
});

export interface PasskeySummary {
  id: string;
  label: string;
  deviceType: string;
  backedUp: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface AuthUser {
  id: string;
  email: string;
  createdAt: string;
}

export interface AuthSessionResponse {
  authenticated: boolean;
  user: AuthUser | null;
  providers?: AuthProvider[];
  passkeyCount?: number;
}

export interface DashboardVaultSummary {
  vaultId: string;
  totalBytes: number;
  manifestVersion: number;
  manifestReady: boolean;
  expiresAt: string;
  createdAt: string;
  accessMode?: VaultAccessMode;
  allowedEmails?: string[];
}

export interface DashboardVaultsResponse {
  vaults: DashboardVaultSummary[];
}
