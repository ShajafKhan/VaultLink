export interface ZipFileInput {
  name: string;
  data: Uint8Array;
  modifiedAt?: Date;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear());
  const dosTime =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((Math.floor(date.getSeconds() / 2)) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);
  return { dosTime, dosDate };
}

function dedupeZipName(rawName: string, used: Set<string>): string {
  const cleaned = rawName.replace(/[\\/\0]+/g, '_').trim() || 'file';
  if (!used.has(cleaned.toLowerCase())) {
    used.add(cleaned.toLowerCase());
    return cleaned;
  }
  const dot = cleaned.lastIndexOf('.');
  const base = dot > 0 ? cleaned.slice(0, dot) : cleaned;
  const ext = dot > 0 ? cleaned.slice(dot) : '';
  let counter = 2;
  while (counter < 10_000) {
    const candidate = `${base} (${counter})${ext}`;
    if (!used.has(candidate.toLowerCase())) {
      used.add(candidate.toLowerCase());
      return candidate;
    }
    counter++;
  }
  return `${base}-${Date.now()}${ext}`;
}

/**
 * Builds an uncompressed (STORE) ZIP archive purely in memory with zero dependencies.
 * Ideal for bundling decrypted VaultLink files client-side without touching any server.
 */
export function buildZipArchive(files: ZipFileInput[]): Blob {
  const encoder = new TextEncoder();
  const usedNames = new Set<string>();
  const localParts: Uint8Array<ArrayBuffer>[] = [];
  const centralParts: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;

  for (const file of files) {
    const safeName = dedupeZipName(file.name, usedNames);
    const nameBytes = encoder.encode(safeName);
    const data = file.data;
    const checksum = crc32(data);
    const { dosTime, dosDate } = toDosTimeDate(file.modifiedAt ?? new Date());

    // Local file header (30 bytes + filename)
    const localBuf = new ArrayBuffer(30 + nameBytes.length);
    const localHeader = new Uint8Array(localBuf);
    const localView = new DataView(localBuf);
    localView.setUint32(0, 0x04034b50, true); // signature
    localView.setUint16(4, 20, true); // version needed
    localView.setUint16(6, 0x0800, true); // UTF-8 filename flag
    localView.setUint16(8, 0, true); // STORE (no compression)
    localView.setUint16(10, dosTime, true);
    localView.setUint16(12, dosDate, true);
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, data.byteLength, true);
    localView.setUint32(22, data.byteLength, true);
    localView.setUint16(26, nameBytes.length, true);
    localView.setUint16(28, 0, true); // extra length
    localHeader.set(nameBytes, 30);

    const dataCopy = new Uint8Array(new ArrayBuffer(data.byteLength));
    dataCopy.set(data);

    localParts.push(localHeader, dataCopy);

    // Central directory header (46 bytes + filename)
    const centralBuf = new ArrayBuffer(46 + nameBytes.length);
    const centralHeader = new Uint8Array(centralBuf);
    const centralView = new DataView(centralBuf);
    centralView.setUint32(0, 0x02014b50, true); // signature
    centralView.setUint16(4, 20, true); // version made by
    centralView.setUint16(6, 20, true); // version needed
    centralView.setUint16(8, 0x0800, true); // UTF-8 flag
    centralView.setUint16(10, 0, true); // STORE
    centralView.setUint16(12, dosTime, true);
    centralView.setUint16(14, dosDate, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, data.byteLength, true);
    centralView.setUint32(24, data.byteLength, true);
    centralView.setUint16(28, nameBytes.length, true);
    centralView.setUint16(30, 0, true); // extra len
    centralView.setUint16(32, 0, true); // comment len
    centralView.setUint16(34, 0, true); // disk start
    centralView.setUint16(36, 0, true); // internal attrs
    centralView.setUint32(38, 0, true); // external attrs
    centralView.setUint32(42, offset, true); // local header offset
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.byteLength + dataCopy.byteLength;
  }

  let centralSize = 0;
  for (const part of centralParts) {
    centralSize += part.byteLength;
  }

  // End of central directory record (22 bytes)
  const eocdBuf = new ArrayBuffer(22);
  const eocdView = new DataView(eocdBuf);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(4, 0, true);
  eocdView.setUint16(6, 0, true);
  eocdView.setUint16(8, files.length, true);
  eocdView.setUint16(10, files.length, true);
  eocdView.setUint32(12, centralSize, true);
  eocdView.setUint32(16, offset, true);
  eocdView.setUint16(20, 0, true);

  return new Blob([...localParts, ...centralParts, new Uint8Array(eocdBuf)], {
    type: 'application/zip',
  });
}

export type FileCategory = 'all' | 'images' | 'docs' | 'media' | 'other';

export function classifyFileCategory(mimeType: string, filename: string): Exclude<FileCategory, 'all'> {
  const lower = mimeType.toLowerCase();
  const ext = filename.toLowerCase().split('.').pop() ?? '';
  if (lower.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) {
    return 'images';
  }
  if (lower.startsWith('audio/') || lower.startsWith('video/') || ['mp3', 'wav', 'ogg', 'mp4', 'webm', 'mov'].includes(ext)) {
    return 'media';
  }
  if (
    lower === 'application/pdf' ||
    lower.startsWith('text/') ||
    lower === 'application/json' ||
    ['pdf', 'txt', 'md', 'csv', 'json', 'doc', 'docx', 'xls', 'xlsx'].includes(ext)
  ) {
    return 'docs';
  }
  return 'other';
}

export function formatTimeRemaining(expiresAtIso: string, nowMs = Date.now()): string | null {
  const targetMs = Date.parse(expiresAtIso);
  if (Number.isNaN(targetMs)) return null;
  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) return 'Expired';
  const totalMinutes = Math.floor(diffMs / 60_000);
  if (totalMinutes >= 48 * 60) return null;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours <= 0) {
    return `Expires in ${Math.max(1, minutes)}m`;
  }
  return `Expires in ${hours}h ${minutes}m`;
}
