import {
  CANARY_VALUE,
  HKDF_EDIT_INFO,
  HKDF_ENC_INFO,
  MIN_PASSPHRASE_LENGTH,
  PBKDF2_ITERATIONS,
  type VaultManifest,
  vaultManifestSchema,
} from '../shared/schemas';

export class InvalidPassphraseError extends Error {
  constructor(message = 'Incorrect passphrase. Please verify and try again.') {
    super(message);
    this.name = 'InvalidPassphraseError';
  }
}

export class CorruptedDataError extends Error {
  constructor(message = 'Encrypted data could not be verified or parsed.') {
    super(message);
    this.name = 'CorruptedDataError';
  }
}

export interface DerivedVaultKeys {
  encryptionKey: CryptoKey;
  editTokenHex: string;
  editTokenHashHex: string;
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function generateSaltBase64(): string {
  const salt = new Uint8Array(new ArrayBuffer(16));
  crypto.getRandomValues(salt);
  return bytesToBase64(salt);
}

export function generateIv(): Uint8Array<ArrayBuffer> {
  const iv = new Uint8Array(new ArrayBuffer(12));
  crypto.getRandomValues(iv);
  return iv;
}

export async function sha256Hex(input: ArrayBuffer | Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', input);
  return bytesToHex(new Uint8Array(digest));
}

export async function deriveVaultKeys(
  passphrase: string,
  saltBase64: string
): Promise<DerivedVaultKeys> {
  const encoder = new TextEncoder();
  const passphraseBytes = encoder.encode(passphrase);
  let saltBytes: Uint8Array<ArrayBuffer>;
  try {
    saltBytes = base64ToBytes(saltBase64);
  } catch {
    throw new CorruptedDataError('Vault salt is not valid base64.');
  }
  if (saltBytes.byteLength !== 16) {
    throw new CorruptedDataError('Vault salt must be 16 bytes.');
  }

  const pbkdf2Key = await crypto.subtle.importKey(
    'raw',
    passphraseBytes,
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const masterBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
    },
    pbkdf2Key,
    256
  );

  const hkdfKey = await crypto.subtle.importKey('raw', masterBits, 'HKDF', false, [
    'deriveKey',
    'deriveBits',
  ]);

  const emptySalt = new Uint8Array(new ArrayBuffer(0));

  const encryptionKey = await crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: emptySalt,
      info: encoder.encode(HKDF_ENC_INFO),
    },
    hkdfKey,
    {
      name: 'AES-GCM',
      length: 256,
    },
    false,
    ['encrypt', 'decrypt']
  );

  const editTokenBits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: emptySalt,
      info: encoder.encode(HKDF_EDIT_INFO),
    },
    hkdfKey,
    256
  );

  const editTokenBytes = new Uint8Array(editTokenBits);
  const editTokenHex = bytesToHex(editTokenBytes);
  // Hash the lowercase hex string encoded as UTF-8 to match server verification
  const editTokenHashHex = await sha256Hex(encoder.encode(editTokenHex));

  return { encryptionKey, editTokenHex, editTokenHashHex };
}

export async function encryptBytes(
  key: CryptoKey,
  plaintext: ArrayBuffer | Uint8Array<ArrayBuffer>
): Promise<{ ciphertext: ArrayBuffer; ivBase64: string }> {
  const iv = generateIv();
  const ciphertext = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
    },
    key,
    plaintext
  );
  return {
    ciphertext,
    ivBase64: bytesToBase64(iv),
  };
}

export async function decryptBytes(
  key: CryptoKey,
  ciphertext: ArrayBuffer,
  ivBase64: string
): Promise<ArrayBuffer> {
  let iv: Uint8Array<ArrayBuffer>;
  try {
    iv = base64ToBytes(ivBase64);
  } catch {
    throw new CorruptedDataError('Encryption IV is not valid base64.');
  }
  if (iv.byteLength !== 12) {
    throw new CorruptedDataError('Encryption IV must be 12 bytes.');
  }
  return crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv,
    },
    key,
    ciphertext
  );
}

export async function encryptManifest(
  key: CryptoKey,
  manifest: VaultManifest
): Promise<{ ciphertext: ArrayBuffer; ivBase64: string }> {
  const validated = vaultManifestSchema.parse(manifest);
  const encoded = new TextEncoder().encode(JSON.stringify(validated));
  return encryptBytes(key, encoded);
}

export async function decryptManifest(
  key: CryptoKey,
  ciphertext: ArrayBuffer,
  ivBase64: string
): Promise<VaultManifest> {
  let plainBuffer: ArrayBuffer;
  try {
    plainBuffer = await decryptBytes(key, ciphertext, ivBase64);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'OperationError') {
      throw new InvalidPassphraseError();
    }
    throw new CorruptedDataError('Unable to decrypt vault manifest.');
  }

  let parsedJson: unknown;
  try {
    const text = new TextDecoder().decode(plainBuffer);
    parsedJson = JSON.parse(text);
  } catch {
    throw new CorruptedDataError('Vault manifest is malformed.');
  }

  const result = vaultManifestSchema.safeParse(parsedJson);
  if (!result.success) {
    if (
      typeof parsedJson === 'object' &&
      parsedJson !== null &&
      (parsedJson as { canary?: unknown }).canary !== CANARY_VALUE
    ) {
      throw new InvalidPassphraseError();
    }
    throw new CorruptedDataError('Vault manifest failed verification.');
  }

  return result.data;
}

const WORD_LIST = [
  'amber', 'anchor', 'atlas', 'birch', 'breeze', 'bridge', 'canyon', 'cedar',
  'cipher', 'clover', 'cobalt', 'copper', 'coral', 'crane', 'crystal', 'delta',
  'drift', 'dune', 'ember', 'falcon', 'fennel', 'flint', 'forest', 'frost',
  'garnet', 'glacier', 'granite', 'harbor', 'hazel', 'helium', 'horizon', 'index',
  'indigo', 'island', 'jasper', 'juniper', 'kelp', 'lantern', 'larch', 'laurel',
  'ledger', 'lichen', 'linden', 'lotus', 'lunar', 'maple', 'marble', 'meadow',
  'meridian', 'moss', 'nectar', 'nickel', 'north', 'oak', 'ochre', 'olive',
  'onyx', 'orbit', 'osprey', 'pebble', 'pine', 'plover', 'quartz', 'raven',
  'redwood', 'ridge', 'river', 'rowan', 'saffron', 'sierra', 'slate', 'solace',
  'spruce', 'summit', 'thistle', 'timber', 'topaz', 'tundra', 'umber', 'valley',
  'velvet', 'verge', 'walnut', 'willow', 'winter', 'yarrow', 'zenith', 'zephyr',
];

function randomInt(max: number): number {
  const arr = new Uint32Array(1);
  const limit = Math.floor(0x100000000 / max) * max;
  let value: number;
  do {
    crypto.getRandomValues(arr);
    value = arr[0];
  } while (value >= limit);
  return value % max;
}

export function generateStrongPassphrase(wordCount = 4): string {
  const chosen: string[] = [];
  for (let i = 0; i < wordCount; i++) {
    chosen.push(WORD_LIST[randomInt(WORD_LIST.length)]);
  }
  const suffix = String(randomInt(900) + 100);
  return `${chosen.join('-')}-${suffix}`;
}

export interface PassphraseStrength {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  meetsMin: boolean;
}

export function evaluatePassphraseStrength(passphrase: string): PassphraseStrength {
  const len = passphrase.length;
  const meetsMin = len >= MIN_PASSPHRASE_LENGTH;

  if (len === 0) {
    return { score: 0, label: 'Empty', meetsMin: false };
  }

  let classes = 0;
  if (/[a-z]/.test(passphrase)) classes++;
  if (/[A-Z]/.test(passphrase)) classes++;
  if (/\d/.test(passphrase)) classes++;
  if (/[^a-zA-Z0-9]/.test(passphrase)) classes++;

  const uniqueChars = new Set(passphrase).size;
  let score = 0;

  if (len >= 8) score += 1;
  if (len >= 12) score += 1;
  if (classes >= 3 || (len >= 18 && uniqueChars >= 9)) score += 1;
  if ((len >= 14 && classes >= 4) || len >= 22) score += 1;

  if (!meetsMin) {
    return {
      score: len >= 4 ? 1 : 0,
      label: `Too short (${len}/${MIN_PASSPHRASE_LENGTH})`,
      meetsMin: false,
    };
  }

  const clamped = Math.min(4, Math.max(1, score)) as 1 | 2 | 3 | 4;
  const labels: Record<1 | 2 | 3 | 4, string> = {
    1: 'Fair',
    2: 'Good',
    3: 'Strong',
    4: 'Very strong',
  };
  return { score: clamped, label: labels[clamped], meetsMin: true };
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, exp);
  const decimals = exp === 0 ? 0 : value >= 100 ? 0 : 1;
  return `${value.toFixed(decimals)} ${units[exp]}`;
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

export function getShortMimeLabel(mimeType: string, filename: string): string {
  const lower = mimeType.toLowerCase();
  if (lower === 'application/pdf') return 'PDF';
  if (lower.startsWith('image/')) return lower.slice(6).replace('jpeg', 'JPG').toUpperCase();
  if (lower.startsWith('video/')) return lower.slice(6).toUpperCase();
  if (lower.startsWith('audio/')) return lower.slice(6).replace('mpeg', 'MP3').toUpperCase();
  if (lower === 'text/markdown') return 'MD';
  if (lower.startsWith('text/')) return 'TEXT';
  if (lower === 'application/json') return 'JSON';
  const dot = filename.lastIndexOf('.');
  if (dot > 0 && dot < filename.length - 1) {
    return filename.slice(dot + 1, dot + 6).toUpperCase();
  }
  return 'FILE';
}

export type PreviewKind = 'image' | 'pdf' | 'text' | 'audio' | 'video' | 'none';

const SAFE_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

export function getPreviewKind(mimeType: string, filename: string): PreviewKind {
  const lower = mimeType.toLowerCase().split(';')[0].trim();
  const ext = filename.toLowerCase().split('.').pop() ?? '';
  if (SAFE_IMAGE_MIMES.has(lower)) {
    return 'image';
  }
  if (lower === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (
    lower.startsWith('text/') ||
    lower === 'application/json' ||
    lower === 'application/xml' ||
    lower === 'application/javascript' ||
    [
      'txt', 'md', 'markdown', 'csv', 'tsv', 'log', 'json', 'xml', 'yaml', 'yml',
      'toml', 'ini', 'env', 'conf', 'cfg', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx',
      'css', 'scss', 'html', 'htm', 'py', 'go', 'rs', 'java', 'c', 'cpp', 'h',
      'rb', 'php', 'sql', 'sh', 'bash', 'zsh', 'dockerfile', 'gitignore',
    ].includes(ext)
  ) {
    return 'text';
  }
  if (lower.startsWith('audio/')) return 'audio';
  if (lower.startsWith('video/')) return 'video';
  return 'none';
}

export function getSafePreviewMime(kind: PreviewKind, mimeType: string): string {
  const lower = mimeType.toLowerCase().split(';')[0].trim();
  if (kind === 'pdf') return 'application/pdf';
  if (kind === 'image' && SAFE_IMAGE_MIMES.has(lower)) return lower;
  if (kind === 'audio' && lower.startsWith('audio/')) return lower;
  if (kind === 'video' && lower.startsWith('video/')) return lower;
  return 'application/octet-stream';
}

export function sanitizeFilename(rawName: string): string {
  const cleaned = rawName
    .replace(/[\u0000-\u001f\u007f/\\]+/g, '_')
    .trim();
  if (!cleaned) return 'untitled';
  return cleaned.slice(0, 255);
}

export function sanitizeMimeType(rawMime: string): string {
  const cleaned = rawMime.trim().toLowerCase();
  if (!cleaned || cleaned.length > 160) return 'application/octet-stream';
  return cleaned;
}
