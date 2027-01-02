import { type FormEvent, useEffect, useState } from 'react';
import { normalizeFolderPath } from '../lib/vaultFs';
import type { ManifestFileEntry } from '../shared/schemas';
import { FolderIcon, FolderInputIcon } from './Icons';
import { Modal } from './Modal';
import { Button } from './ui/button';
import { Input } from './ui/input';

interface MoveFileModalProps {
  file: ManifestFileEntry | null;
  folders: readonly string[];
  busy?: boolean;
  onClose: () => void;
  onMove: (fileId: string, destinationFolder: string) => Promise<void>;
}

export function MoveFileModal({
  file,
  folders,
  busy = false,
  onClose,
  onMove,
}: MoveFileModalProps) {
  const [selectedFolder, setSelectedFolder] = useState('');
  const [customPath, setCustomPath] = useState('');

  useEffect(() => {
    if (file) {
      setSelectedFolder(normalizeFolderPath(file.folder ?? ''));
      setCustomPath('');
    }
  }, [file]);

  const currentFolder = file ? normalizeFolderPath(file.folder ?? '') : '';
  const targetFolder = customPath.trim() ? normalizeFolderPath(customPath) : selectedFolder;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!file || busy) return;
    await onMove(file.id, targetFolder);
  }

  return (
    <Modal
      open={Boolean(file)}
      onClose={() => {
        if (!busy) onClose();
      }}
      title="Move file"
      description={file ? `Choose a destination folder for "${file.name}".` : undefined}
      maxWidthClass="max-w-md"
    >
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div
          className="max-h-56 overflow-y-auto divide-y radius-token border"
          style={{
            borderColor: 'var(--border-hairline)',
            backgroundColor: 'var(--bg-canvas)',
          }}
          role="radiogroup"
          aria-label="Destination folder"
        >
          <button
            type="button"
            role="radio"
            aria-checked={customPath.trim() === '' && selectedFolder === ''}
            onClick={() => {
              setSelectedFolder('');
              setCustomPath('');
            }}
            className="btn-transition w-full flex items-center gap-2.5 px-3.5 min-h-[44px] text-left text-sm cursor-pointer hover:bg-[var(--bg-subtle)]"
            style={{
              backgroundColor:
                customPath.trim() === '' && selectedFolder === ''
                  ? 'var(--bg-subtle)'
                  : 'transparent',
              color: 'var(--text-primary)',
            }}
          >
            <FolderIcon className="w-4 h-4 shrink-0 opacity-75" />
            <span className="font-medium flex-1">Root folder</span>
            {currentFolder === '' && (
              <span className="text-[11px] font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
                current
              </span>
            )}
          </button>

          {folders.map((folderPath) => {
            const active = customPath.trim() === '' && selectedFolder === folderPath;
            return (
              <button
                key={folderPath}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => {
                  setSelectedFolder(folderPath);
                  setCustomPath('');
                }}
                className="btn-transition w-full flex items-center gap-2.5 px-3.5 min-h-[44px] text-left text-sm font-mono-tabular cursor-pointer hover:bg-[var(--bg-subtle)]"
                style={{
                  backgroundColor: active ? 'var(--bg-subtle)' : 'transparent',
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              >
                <FolderIcon className="w-4 h-4 shrink-0 opacity-75" />
                <span className="truncate flex-1">{folderPath}</span>
                {currentFolder === folderPath && (
                  <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    current
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="move-custom-folder" className="block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Or create a new nested folder path
          </label>
          <Input
            id="move-custom-folder"
            type="text"
            autoComplete="off"
            spellCheck={false}
            value={customPath}
            disabled={busy}
            onChange={(e) => setCustomPath(e.target.value)}
            placeholder="e.g. archive/2027"
            className="font-mono-tabular text-xs"
          />
        </div>

        <div
          className="flex items-center justify-end gap-2 pt-3 border-t"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || targetFolder === currentFolder}>
            <FolderInputIcon className="w-4 h-4" />
            <span>{busy ? 'Moving...' : 'Move File'}</span>
          </Button>
        </div>
      </form>
    </Modal>
  );
}
