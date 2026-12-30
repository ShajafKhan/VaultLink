import { describe, expect, it } from 'vitest';
import {
  buildZipArchive,
  classifyFileCategory,
  crc32,
  formatTimeRemaining,
} from '../src/lib/zip';

describe('src/lib/zip', () => {
  it('computes standard CRC32 checksum', () => {
    const bytes = new TextEncoder().encode('123456789');
    expect(crc32(bytes)).toBe(0xcbf43926);
  });

  it('builds a valid STORE zip archive with deduplicated filenames', async () => {
    const enc = new TextEncoder();
    const blob = buildZipArchive([
      { name: 'note.txt', data: enc.encode('hello world') },
      { name: 'note.txt', data: enc.encode('second copy') },
    ]);

    expect(blob.type).toBe('application/zip');
    const buf = await blob.arrayBuffer();
    const view = new DataView(buf);

    // Local file header signature PK\x03\x04
    expect(view.getUint32(0, true)).toBe(0x04034b50);

    // EOCD signature PK\x05\x06 at tail (22 bytes)
    expect(view.getUint32(buf.byteLength - 22, true)).toBe(0x06054b50);
    // Entry count = 2
    expect(view.getUint16(buf.byteLength - 12, true)).toBe(2);

    // Both filenames appear in the archive
    const text = new TextDecoder().decode(buf);
    expect(text).toContain('note.txt');
    expect(text).toContain('note (2).txt');
    expect(text).toContain('hello world');
    expect(text).toContain('second copy');
  });

  it('classifies file categories cleanly', () => {
    expect(classifyFileCategory('image/png', 'photo.png')).toBe('images');
    expect(classifyFileCategory('application/pdf', 'doc.pdf')).toBe('docs');
    expect(classifyFileCategory('video/mp4', 'clip.mp4')).toBe('media');
    expect(classifyFileCategory('application/zip', 'archive.zip')).toBe('other');
  });

  it('formats live countdown only within 48h window', () => {
    const now = Date.parse('2026-12-30T12:00:00Z');
    expect(formatTimeRemaining('2026-12-30T11:59:00Z', now)).toBe('Expired');
    expect(formatTimeRemaining('2026-12-30T12:25:00Z', now)).toBe('Expires in 25m');
    expect(formatTimeRemaining('2026-12-31T14:10:00Z', now)).toBe('Expires in 26h 10m');
    expect(formatTimeRemaining('2027-01-10T12:00:00Z', now)).toBeNull();
  });
});
