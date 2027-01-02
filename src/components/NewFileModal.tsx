import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { getFolderBreadcrumbs, inferMimeFromFilename, parseGithubStylePath } from '../lib/vaultFs';
import { MAX_NOTE_CHARS } from '../shared/schemas';
import { FilePlusIcon, FolderIcon } from './Icons';
import { Modal } from './Modal';
import { Button } from './ui/button';
import { Input } from './ui/input';

interface NewFileModalProps {
  open: boolean;
  currentFolder: string;
  busy?: boolean;
  onClose: () => void;
  onCreate: (payload: { folder: string; name: string; content: string; mimeType: string }) => Promise<void>;
}

/**
 * GitHub-style single-input new file creator.
 * Typing `/` inside the filename automatically creates nested subfolders.
 */
export function NewFileModal({
  open,
  currentFolder,
  busy = false,
  onClose,
  onCreate,
}: NewFileModalProps) {
  const [rawPath, setRawPath] = useState('');
  const [content, setContent] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setRawPath('');
      setContent('');
      setError(null);
    }
  }, [open]);

  const parsed = useMemo(() => parseGithubStylePath(rawPath, currentFolder), [rawPath, currentFolder]);
  const crumbs = useMemo(() => getFolderBreadcrumbs(parsed.folder), [parsed.folder]);
  const detectedMime = parsed.name ? inferMimeFromFilename(parsed.name) : 'text/plain';

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!parsed.name) {
      setError('Enter a filename (for example, notes.md or docs/2027/plan.txt).');
      return;
    }
    if (content.length === 0) {
      setError('Enter file content before saving.');
      return;
    }
    setError(null);
    await onCreate({
      folder: parsed.folder,
      name: parsed.name,
      content,
      mimeType: detectedMime,
    });
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      title="Create new file"
      description="Type `/` in the filename to place it inside nested subfolders automatically."
      maxWidthClass="max-w-2xl"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="space-y-2">
          <label htmlFor="new-file-path" className="block text-sm font-medium">
            Filename or path
          </label>
          <Input
            id="new-file-path"
            data-autofocus=""
            type="text"
            autoComplete="off"
            spellCheck={false}
            value={rawPath}
            disabled={busy}
            invalid={Boolean(error && !parsed.name)}
            onChange={(e) => {
              setRawPath(e.target.value);
              if (error) setError(null);
            }}
            placeholder={
              currentFolder ? 'notes.md or sub/notes.md' : 'README.md or docs/specs/plan.md'
            }
            className="font-mono-tabular"
          />

          {/* Live GitHub-style path preview */}
          <div
            className="flex flex-wrap items-center gap-1.5 text-xs font-mono-tabular px-3 py-2 radius-token border"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
            aria-live="polite"
          >
            <FolderIcon className="w-3.5 h-3.5 shrink-0 opacity-75" />
            <span>Root</span>
            {crumbs.map((c) => (
              <span key={c.path} className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>
                  /
                </span>
                <span style={{ color: 'var(--text-primary)' }}>{c.label}</span>
              </span>
            ))}
            <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>
              /
            </span>
            <span
              className={parsed.name ? 'font-medium' : 'italic'}
              style={{ color: parsed.name ? 'var(--text-primary)' : 'var(--text-muted)' }}
            >
              {parsed.name || 'filename'}
            </span>
            {parsed.name && (
              <span className="ml-auto text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {detectedMime}
              </span>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="new-file-content" className="block text-sm font-medium">
            Content
          </label>
          <textarea
            id="new-file-content"
            rows={10}
            maxLength={MAX_NOTE_CHARS}
            value={content}
            disabled={busy}
            onChange={(e) => {
              setContent(e.target.value);
              if (error) setError(null);
            }}
            placeholder="Write plaintext, Markdown, JSON, CSV, or code..."
            className="w-full px-3.5 py-3 radius-token border text-xs font-mono-tabular leading-relaxed resize-y"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: error && content.length === 0 ? 'var(--status-danger)' : 'var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          />
          <p className="text-xs font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
            Encrypted client-side with AES-256-GCM before upload · {content.length.toLocaleString()} /{' '}
            {MAX_NOTE_CHARS.toLocaleString()} chars
          </p>
        </div>

        {error && (
          <p role="alert" className="text-xs" style={{ color: 'var(--status-danger)' }}>
            {error}
          </p>
        )}

        <div
          className="flex items-center justify-end gap-2 pt-3 border-t"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy}>
            <FilePlusIcon className="w-4 h-4" />
            <span>{busy ? 'Encrypting...' : 'Encrypt & Create'}</span>
          </Button>
        </div>
      </form>
    </Modal>
  );
}
