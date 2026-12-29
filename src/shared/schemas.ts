import { z } from 'zod';

export const MAX_FILE_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_VAULT_BYTES = 250 * 1024 * 1024; // 250 MB
export const GCM_TAG_OVERHEAD_BYTES = 16;
export const MAX_ENCRYPTED_FILE_BYTES = MAX_FILE_BYTES + GCM_TAG_OVERHEAD_BYTES;
export const MAX_MANIFEST_BYTES = 4 * 1024 * 1024; // 4 MB safety cap

export const ALLOWED_TTL_DAYS = [7, 30, 90, 360] as const;
export type TtlDays = (typeof ALLOWED_TTL_DAYS)[number];
export const DEFAULT_TTL_DAYS: TtlDays = 30;

export const MIN_PASSPHRASE_LENGTH = 12;
export const PBKDF2_ITERATIONS = 600_000;
export const CANARY_VALUE = 'vaultlink:ok';
export const HKDF_ENC_INFO = 'vaultlink-enc-v1';
export const HKDF_EDIT_INFO = 'vaultlink-edit-v1';

export const VAULT_ID_REGEX = /^[A-Za-z0-9_-]{10}$/;
export const FILE_ID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const EDIT_TOKEN_HEX_REGEX = /^[0-9a-f]{64}$/i;
export const BASE64_16_BYTES_REGEX = /^[A-Za-z0-9+/]{22}==$/;
export const BASE64_12_BYTES_REGEX = /^[A-Za-z0-9+/]{16}$/;

export const createVaultRequestSchema = z.object({
  salt: z.string().regex(BASE64_16_BYTES_REGEX, 'Salt must be base64-encoded 16 bytes.'),
  manifestIv: z.string().regex(BASE64_12_BYTES_REGEX, 'Manifest IV must be base64-encoded 12 bytes.'),
  editTokenHash: z.string().regex(EDIT_TOKEN_HEX_REGEX, 'Edit token hash must be SHA-256 hex.'),
  ttlDays: z.union([z.literal(7), z.literal(30), z.literal(90), z.literal(360)]),
  turnstileToken: z.string().max(4096).optional(),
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

export const manifestFileEntrySchema = z.object({
  id: z.string().regex(FILE_ID_REGEX),
  name: z.string().min(1).max(255),
  mimeType: z.string().min(1).max(160),
  size: z.number().int().min(0).max(MAX_FILE_BYTES),
  iv: z.string().regex(BASE64_12_BYTES_REGEX),
  uploadedAt: z.string().min(1).max(64),
});

export type ManifestFileEntry = z.infer<typeof manifestFileEntrySchema>;

export const vaultManifestSchema = z.object({
  version: z.literal(1),
  canary: z.literal(CANARY_VALUE),
  vaultName: z.string().trim().min(1).max(120),
  files: z.array(manifestFileEntrySchema).max(2000),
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
  maxFileBytes: number;
  maxVaultBytes: number;
}
