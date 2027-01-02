import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { formatBytes, formatDate, type PreviewKind } from '../crypto/engine';
import { getFullFilePath } from '../lib/vaultFs';
import type { ManifestFileEntry } from '../shared/schemas';
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  DownloadIcon,
  MaximizeIcon,
  MinimizeIcon,
} from './Icons';
import { Modal } from './Modal';
import { Button } from './ui/button';
import { Skeleton } from './ui/skeleton';
import { useDelayedLoading } from './ui/smart-skeleton';
import { TextMorph } from './ui/text-motion';

export interface ActivePreview {
  entry: ManifestFileEntry;
  kind: PreviewKind;
  objectUrl: string | null;
  textContent: string | null;
}

interface PreviewModalProps {
  preview: ActivePreview | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onDownload: (entry: ManifestFileEntry) => void;
  hasPrev?: boolean;
  hasNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
  positionLabel?: string;
}

function getFileExt(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

function parseCsvRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else if (ch !== '\r') {
      cell += ch;
    }
    if (rows.length >= 200) break;
  }
  row.push(cell);
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

function renderInlineMarkdown(line: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const regex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\((https?:\/\/[^\s)]+)\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${idx++}`}
          className="font-mono text-[0.9em] px-1 py-0.5 rounded"
          style={{ backgroundColor: 'var(--bg-subtle)' }}
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(<strong key={`${keyPrefix}-b-${idx++}`}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(<em key={`${keyPrefix}-i-${idx++}`}>{token.slice(1, -1)}</em>);
    } else if (token.startsWith('[')) {
      const labelEnd = token.indexOf('](');
      const label = token.slice(1, labelEnd);
      const href = match[2];
      nodes.push(
        <a
          key={`${keyPrefix}-a-${idx++}`}
          href={href}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="underline hover:opacity-80"
        >
          {label}
        </a>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }
  return nodes;
}

function SafeMarkdownView({ content }: { content: string }) {
  const blocks = useMemo(() => {
    const lines = content.split(/\r?\n/);
    const elements: ReactNode[] = [];
    let i = 0;
    let key = 0;

    while (i < lines.length) {
      const line = lines[i];
      if (line.trim().startsWith('```')) {
        const codeLines: string[] = [];
        i += 1;
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          codeLines.push(lines[i]);
          i += 1;
        }
        i += 1;
        elements.push(
          <pre
            key={`pre-${key++}`}
            className="font-mono text-xs p-3.5 radius-token border overflow-x-auto leading-relaxed"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-hairline)',
            }}
          >
            <code>{codeLines.join('\n')}</code>
          </pre>
        );
        continue;
      }

      const heading = line.match(/^(#{1,4})\s+(.+)$/);
      if (heading) {
        const level = heading[1].length;
        const text = heading[2];
        const cls =
          level === 1
            ? 'text-xl font-semibold pt-2'
            : level === 2
              ? 'text-lg font-semibold pt-2'
              : level === 3
                ? 'text-base font-semibold pt-1'
                : 'text-sm font-semibold pt-1';
        elements.push(
          <p key={`h-${key++}`} className={cls} style={{ color: 'var(--text-primary)' }}>
            {renderInlineMarkdown(text, `h-${key}`)}
          </p>
        );
        i += 1;
        continue;
      }

      if (/^[-*]\s+/.test(line.trim())) {
        const items: string[] = [];
        while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^[-*]\s+/, ''));
          i += 1;
        }
        elements.push(
          <ul key={`ul-${key++}`} className="list-disc pl-5 space-y-1 text-sm">
            {items.map((item, idx) => (
              <li key={idx}>{renderInlineMarkdown(item, `li-${key}-${idx}`)}</li>
            ))}
          </ul>
        );
        continue;
      }

      if (/^---+$/.test(line.trim())) {
        elements.push(
          <hr key={`hr-${key++}`} style={{ borderColor: 'var(--border-hairline)' }} />
        );
        i += 1;
        continue;
      }

      if (line.trim() === '') {
        i += 1;
        continue;
      }

      elements.push(
        <p key={`p-${key++}`} className="text-sm leading-relaxed">
          {renderInlineMarkdown(line, `p-${key}`)}
        </p>
      );
      i += 1;
    }

    return elements;
  }, [content]);

  return (
    <div
      className="space-y-3 p-5 max-h-[60vh] overflow-y-auto radius-token border"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        borderColor: 'var(--border-hairline)',
        color: 'var(--text-primary)',
      }}
    >
      {blocks}
    </div>
  );
}

export function PreviewModal({
  preview,
  loading,
  error,
  onClose,
  onDownload,
  hasPrev = false,
  hasNext = false,
  onPrev,
  onNext,
  positionLabel,
}: PreviewModalProps) {
  const showSkeleton = useDelayedLoading(loading, 300);
  const [textView, setTextView] = useState<'rendered' | 'raw'>('rendered');
  const [imageZoom, setImageZoom] = useState(false);
  const [copied, setCopied] = useState(false);

  const ext = preview ? getFileExt(preview.entry.name) : '';
  const isMarkdown =
    Boolean(preview) &&
    (preview?.entry.mimeType === 'text/markdown' || ext === 'md' || ext === 'markdown');
  const isCsv =
    Boolean(preview) &&
    (preview?.entry.mimeType === 'text/csv' || ext === 'csv' || ext === 'tsv');

  const csvRows = useMemo(() => {
    if (!isCsv || !preview?.textContent) return null;
    const delimiter = ext === 'tsv' ? '\t' : ',';
    return parseCsvRows(preview.textContent, delimiter);
  }, [isCsv, ext, preview?.textContent]);

  useEffect(() => {
    setImageZoom(false);
    setCopied(false);
    setTextView('rendered');
  }, [preview?.entry.id]);

  useEffect(() => {
    if (!preview && !loading && !error) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA') return;
      if (e.key === 'ArrowLeft' && hasPrev && onPrev) {
        e.preventDefault();
        onPrev();
      } else if (e.key === 'ArrowRight' && hasNext && onNext) {
        e.preventDefault();
        onNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [preview, loading, error, hasPrev, hasNext, onPrev, onNext]);

  async function handleCopyText() {
    if (!preview?.textContent) return;
    try {
      await navigator.clipboard.writeText(preview.textContent);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <Modal
      open={Boolean(preview) || loading || Boolean(error)}
      onClose={onClose}
      title={preview?.entry.name ?? 'Loading preview'}
      description={
        preview
          ? `${getFullFilePath(preview.entry)} · ${preview.entry.mimeType} · ${formatBytes(preview.entry.size)} · ${formatDate(preview.entry.uploadedAt)}`
          : undefined
      }
      maxWidthClass="max-w-4xl"
    >
      {loading ? (
        <div className="w-full min-h-[200px]" aria-busy="true">
          <p role="status" className="sr-only">
            Decrypting file preview...
          </p>
          {showSkeleton && <Skeleton className="w-full aspect-video" />}
        </div>
      ) : error ? (
        <div className="py-8 text-center space-y-2 content-reveal">
          <p className="text-sm font-medium" style={{ color: 'var(--status-danger)' }}>
            Unable to preview file
          </p>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            {error}
          </p>
        </div>
      ) : preview ? (
        <div className="space-y-4 content-reveal">
          {/* Contextual Preview Toolbar */}
          {(preview.kind === 'image' || preview.kind === 'text') && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {(isMarkdown || isCsv) && (
                  <div
                    role="group"
                    aria-label="Preview format"
                    className="inline-flex items-center radius-token border overflow-hidden"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    <button
                      type="button"
                      aria-pressed={textView === 'rendered'}
                      onClick={() => setTextView('rendered')}
                      className="btn-transition px-3 min-h-[36px] text-xs font-medium cursor-pointer"
                      style={{
                        backgroundColor: textView === 'rendered' ? 'var(--bg-subtle)' : 'transparent',
                        color: textView === 'rendered' ? 'var(--text-primary)' : 'var(--text-secondary)',
                      }}
                    >
                      {isCsv ? 'Table' : 'Rendered'}
                    </button>
                    <button
                      type="button"
                      aria-pressed={textView === 'raw'}
                      onClick={() => setTextView('raw')}
                      className="btn-transition px-3 min-h-[36px] text-xs font-medium border-l cursor-pointer"
                      style={{
                        borderColor: 'var(--border-hairline)',
                        backgroundColor: textView === 'raw' ? 'var(--bg-subtle)' : 'transparent',
                        color: textView === 'raw' ? 'var(--text-primary)' : 'var(--text-secondary)',
                      }}
                    >
                      Raw
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                {preview.kind === 'image' && (
                  <button
                    type="button"
                    onClick={() => setImageZoom((z) => !z)}
                    className="btn-transition inline-flex items-center gap-1.5 px-3 min-h-[36px] radius-token border text-xs font-medium cursor-pointer hover:bg-[var(--bg-subtle)]"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {imageZoom ? <MinimizeIcon className="w-3.5 h-3.5" /> : <MaximizeIcon className="w-3.5 h-3.5" />}
                    <TextMorph text={imageZoom ? 'Fit' : 'Actual size'} />
                  </button>
                )}
                {preview.kind === 'text' && preview.textContent !== null && (
                  <button
                    type="button"
                    onClick={() => void handleCopyText()}
                    className="btn-transition inline-flex items-center gap-1.5 px-3 min-h-[36px] radius-token border text-xs font-medium cursor-pointer hover:bg-[var(--bg-subtle)]"
                    style={{
                      borderColor: copied ? 'var(--status-success)' : 'var(--border-hairline)',
                      color: copied ? 'var(--status-success)' : 'var(--text-secondary)',
                    }}
                  >
                    {copied ? <CheckIcon className="w-3.5 h-3.5 check-pop" /> : <CopyIcon className="w-3.5 h-3.5" />}
                    <TextMorph text={copied ? 'Copied' : 'Copy'} />
                  </button>
                )}
              </div>
            </div>
          )}

          {preview.kind === 'image' && preview.objectUrl && (
            <div
              className={`w-full radius-token border p-2 ${
                imageZoom
                  ? 'overflow-auto max-h-[65vh]'
                  : 'flex items-center justify-center overflow-hidden'
              }`}
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-hairline)',
                ...(imageZoom ? {} : { aspectRatio: '16 / 10' }),
              }}
            >
              <img
                src={preview.objectUrl}
                alt={`Decrypted preview of ${preview.entry.name}`}
                decoding="async"
                referrerPolicy="no-referrer"
                onClick={() => setImageZoom((z) => !z)}
                className={
                  imageZoom
                    ? 'max-w-none cursor-zoom-out'
                    : 'max-w-full max-h-full object-contain cursor-zoom-in'
                }
              />
            </div>
          )}

          {preview.kind === 'pdf' && preview.objectUrl && (
            <div
              className="w-full overflow-hidden radius-token border"
              style={{
                borderColor: 'var(--border-hairline)',
                height: 'min(62vh, 580px)',
              }}
            >
              <iframe
                src={preview.objectUrl}
                title={preview.entry.name}
                className="w-full h-full border-0"
              />
            </div>
          )}

          {preview.kind === 'text' && preview.textContent !== null && (
            isMarkdown && textView === 'rendered' ? (
              <SafeMarkdownView content={preview.textContent} />
            ) : isCsv && textView === 'rendered' && csvRows && csvRows.length > 0 ? (
              <div
                className="max-h-[60vh] overflow-auto radius-token border"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-hairline)',
                }}
              >
                <table className="w-full text-xs text-left border-collapse font-mono-tabular">
                  <thead
                    className="sticky top-0"
                    style={{ backgroundColor: 'var(--bg-subtle)' }}
                  >
                    <tr className="border-b" style={{ borderColor: 'var(--border-hairline)' }}>
                      {csvRows[0].map((header, idx) => (
                        <th key={idx} className="px-3 py-2 font-semibold whitespace-nowrap">
                          {header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
                    {csvRows.slice(1).map((row, rIdx) => (
                      <tr key={rIdx} style={{ borderColor: 'var(--border-hairline)' }}>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="px-3 py-2 whitespace-nowrap">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <pre
                className="font-mono-tabular text-xs leading-relaxed p-4 overflow-auto max-h-[60vh] radius-token border whitespace-pre-wrap break-words"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              >
                {preview.textContent}
              </pre>
            )
          )}

          {preview.kind === 'audio' && preview.objectUrl && (
            <div className="py-6">
              <audio controls src={preview.objectUrl} className="w-full" />
            </div>
          )}

          {preview.kind === 'video' && preview.objectUrl && (
            <div
              className="w-full overflow-hidden radius-token border"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-hairline)',
                aspectRatio: '16 / 9',
              }}
            >
              <video controls src={preview.objectUrl} className="w-full h-full" />
            </div>
          )}

          {preview.kind === 'none' && (
            <div className="py-8 text-center space-y-2">
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                Inline preview is not available for this file type. Download it to open locally.
              </p>
            </div>
          )}

          <div
            className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <div className="flex items-center gap-1.5">
              {(hasPrev || hasNext || positionLabel) && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!hasPrev}
                    onClick={onPrev}
                    aria-label="Previous file"
                  >
                    <ChevronLeftIcon className="w-4 h-4" />
                    <span className="hidden sm:inline">Prev</span>
                  </Button>
                  {positionLabel && (
                    <span className="text-xs font-mono-tabular px-2" style={{ color: 'var(--text-muted)' }}>
                      {positionLabel}
                    </span>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!hasNext}
                    onClick={onNext}
                    aria-label="Next file"
                  >
                    <span className="hidden sm:inline">Next</span>
                    <ChevronRightIcon className="w-4 h-4" />
                  </Button>
                </>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={onClose}>
                Close
              </Button>
              <Button onClick={() => onDownload(preview.entry)}>
                <DownloadIcon className="w-4 h-4" />
                Download
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
