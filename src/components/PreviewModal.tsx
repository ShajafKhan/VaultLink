import { formatBytes, type PreviewKind } from '../crypto/engine';
import type { ManifestFileEntry } from '../shared/schemas';
import { DownloadIcon } from './Icons';
import { Modal } from './Modal';
import { Button } from './ui/button';
import { Skeleton } from './ui/skeleton';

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
}

export function PreviewModal({
  preview,
  loading,
  error,
  onClose,
  onDownload,
}: PreviewModalProps) {
  return (
    <Modal
      open={Boolean(preview) || loading || Boolean(error)}
      onClose={onClose}
      title={preview?.entry.name ?? 'Loading preview'}
      description={
        preview
          ? `${preview.entry.mimeType} · ${formatBytes(preview.entry.size)}`
          : undefined
      }
      maxWidthClass="max-w-4xl"
    >
      {loading ? (
        <div className="w-full" aria-busy="true">
          <p role="status" className="sr-only">
            Decrypting file preview...
          </p>
          <Skeleton className="w-full aspect-video" />
        </div>
      ) : error ? (
        <div className="py-8 text-center space-y-2 handoff-in">
          <p className="text-sm font-medium" style={{ color: 'var(--status-danger)' }}>
            Unable to preview file
          </p>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            {error}
          </p>
        </div>
      ) : preview ? (
        <div className="space-y-4 handoff-in">
          {preview.kind === 'image' && preview.objectUrl && (
            <div
              className="w-full flex items-center justify-center overflow-hidden radius-token border p-2"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-hairline)',
                aspectRatio: '16 / 10',
              }}
            >
              <img
                src={preview.objectUrl}
                alt={`Decrypted preview of ${preview.entry.name}`}
                decoding="async"
                referrerPolicy="no-referrer"
                className="max-w-full max-h-full object-contain"
              />
            </div>
          )}

          {preview.kind === 'pdf' && preview.objectUrl && (
            <div
              className="w-full overflow-hidden radius-token border"
              style={{
                borderColor: 'var(--border-hairline)',
                height: 'min(60vh, 560px)',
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
            className="flex items-center justify-end gap-3 pt-4 border-t"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <Button variant="outline" onClick={onClose}>
              Close
            </Button>
            <Button onClick={() => onDownload(preview.entry)}>
              <DownloadIcon className="w-4 h-4" />
              Download
            </Button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
