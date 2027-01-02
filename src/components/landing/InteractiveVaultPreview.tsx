import { useState } from 'react';
import { shouldInterceptLink } from '../Breadcrumb';
import {
  ArrowRightIcon,
  ChevronRightIcon,
  FileTypeIcon,
  FolderOpenIcon,
  LockIcon,
  UnlockIcon,
} from '../Icons';
import { buttonVariants } from '../ui/button';
import { Button } from '../ui/button';
import { TextMorph } from '../ui/text-motion';

interface DemoFile {
  id: string;
  folder: string;
  name: string;
  blobId: string;
  mime: string;
  size: string;
  ivShort: string;
  kind: 'text' | 'csv' | 'code';
  preview: string;
  rows?: ReadonlyArray<readonly [string, string, string]>;
}

const DEMO_FILES: readonly DemoFile[] = [
  {
    id: 'readme',
    folder: '',
    name: 'handover-checklist.md',
    blobId: 'obj_7a9c4e12b803f4d1',
    mime: 'text/markdown',
    size: '1.8 KB',
    ivShort: '9f3a...e41c',
    kind: 'text',
    preview:
      'Client handover notes\n\n1. Verify staging DNS cutover after 18:00 UTC.\n2. Share vault passphrase over a separate channel (Signal or phone).\n3. Confirm recipient downloads ZIP archive before the 7-day expiry.',
  },
  {
    id: 'config',
    folder: '',
    name: 'env.template',
    blobId: 'obj_3d08f56a12c79b2e',
    mime: 'text/plain',
    size: '642 B',
    ivShort: '4c82...b710',
    kind: 'code',
    preview:
      'PUBLIC_APP_ORIGIN=https://vault.example\nRETENTION_DAYS=7\nMAX_FILE_BYTES=52428800\nKEY_DERIVATION=PBKDF2-SHA256-600K',
  },
  {
    id: 'budget',
    folder: 'contracts',
    name: 'milestone-schedule.csv',
    blobId: 'obj_c5218a9e401df883',
    mime: 'text/csv',
    size: '914 B',
    ivShort: '2e11...8a94',
    kind: 'csv',
    preview: 'Phase,Deliverable,Window',
    rows: [
      ['Phase 1', 'Discovery & schema review', 'Week 1'],
      ['Phase 2', 'Encrypted upload pipeline', 'Week 3'],
      ['Phase 3', 'Release sign-off & handover', 'Week 4'],
    ],
  },
  {
    id: 'summary',
    folder: 'contracts',
    name: 'scope-summary.txt',
    blobId: 'obj_e8420c7f5b661a09',
    mime: 'text/plain',
    size: '1.2 KB',
    ivShort: '7b04...1d65',
    kind: 'text',
    preview:
      'This sample folder demonstrates how VaultLink encrypts nested folder paths inside the manifest itself. When locked, the server cannot tell that a "contracts" folder exists or read any filename.',
  },
] as const;

interface InteractiveVaultPreviewProps {
  onNavigate: (path: string) => void;
}

export function InteractiveVaultPreview({ onNavigate }: InteractiveVaultPreviewProps) {
  const [isLocked, setIsLocked] = useState(false);
  const [currentFolder, setCurrentFolder] = useState<string>('');
  const [selectedId, setSelectedId] = useState<string>('readme');

  const visibleFiles = DEMO_FILES.filter((file) =>
    isLocked ? true : file.folder === currentFolder
  );
  const showContractsFolder = !isLocked && currentFolder === '';
  const selectedFile =
    DEMO_FILES.find((f) => f.id === selectedId) ?? DEMO_FILES[0];

  function renderFileIcon(file: DemoFile) {
    if (isLocked) return <LockIcon className="w-4 h-4 shrink-0" />;
    return <FileTypeIcon mimeType={file.mime} filename={file.name} className="w-4 h-4 shrink-0" />;
  }

  return (
    <section
      id="vault-preview"
      aria-labelledby="preview-heading"
      className="pt-10 border-t space-y-6"
      style={{ borderColor: 'var(--border-hairline)' }}
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5 max-w-[60ch]">
          <h2 id="preview-heading" className="text-xl sm:text-2xl font-semibold tracking-tight">
            Inside a VaultLink folder
          </h2>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            Explore this local sample vault. Open folders, inspect files inline, and lock the preview to see how filenames and directory structure disappear from server view.
          </p>
        </div>

        <Button
          type="button"
          variant={isLocked ? 'default' : 'outline'}
          onClick={() => setIsLocked((prev) => !prev)}
          className="self-start sm:self-auto shrink-0"
        >
          {isLocked ? <UnlockIcon className="w-4 h-4" /> : <LockIcon className="w-4 h-4" />}
          <TextMorph text={isLocked ? 'Decrypt preview' : 'Lock preview'} />
        </Button>
      </div>

      <div
        className="border radius-token overflow-hidden"
        style={{
          borderColor: 'var(--border-hairline)',
          backgroundColor: 'var(--bg-surface)',
        }}
      >
        {/* Top bar */}
        <div
          className="px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3 border-b"
          style={{
            borderColor: 'var(--border-hairline)',
            backgroundColor: 'var(--bg-subtle)',
          }}
        >
          <div className="flex items-center gap-1.5 text-xs font-mono-tabular min-w-0">
            <button
              type="button"
              onClick={() => setCurrentFolder('')}
              disabled={isLocked}
              className="hover:underline cursor-pointer disabled:cursor-default truncate"
              style={{ color: currentFolder && !isLocked ? 'var(--text-secondary)' : 'var(--text-primary)' }}
            >
              {isLocked ? 'vault/sample-handover (sealed)' : 'sample-handover'}
            </button>
            {!isLocked && currentFolder && (
              <>
                <ChevronRightIcon className="w-3.5 h-3.5 shrink-0" />
                <span style={{ color: 'var(--text-primary)' }}>{currentFolder}</span>
              </>
            )}
          </div>
          <div className="flex items-center gap-3 text-xs font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
            <span>{isLocked ? 'Encrypted manifest' : 'Sample data · local only'}</span>
            <span>Expires in 06d:23h:48m</span>
          </div>
        </div>

        {/* Body */}
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Left: Folder & File List */}
          <div
            className="lg:col-span-5 divide-y border-b lg:border-b-0 lg:border-r"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            {showContractsFolder && (
              <button
                type="button"
                onClick={() => {
                  setCurrentFolder('contracts');
                  setSelectedId('budget');
                }}
                className="w-full px-4 sm:px-5 min-h-[48px] flex items-center justify-between gap-3 text-left text-sm interactive-row cursor-pointer"
                style={{ color: 'var(--text-primary)' }}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <FolderOpenIcon className="w-4 h-4 shrink-0" />
                  <span className="font-medium truncate">contracts</span>
                </span>
                <span className="text-xs font-mono-tabular shrink-0" style={{ color: 'var(--text-muted)' }}>
                  2 files
                </span>
              </button>
            )}

            {visibleFiles.map((file) => {
              const isSelected = file.id === selectedFile.id;
              return (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => setSelectedId(file.id)}
                  className="w-full px-4 sm:px-5 min-h-[48px] flex items-center justify-between gap-3 text-left text-sm interactive-row cursor-pointer"
                  style={{
                    backgroundColor: isSelected ? 'var(--bg-canvas)' : 'transparent',
                    color: isSelected ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    {renderFileIcon(file)}
                    <span className={`truncate ${isLocked ? 'font-mono-tabular text-xs' : 'font-medium'}`}>
                      {isLocked ? `${file.blobId}.bin` : file.name}
                    </span>
                  </span>
                  <span className="text-xs font-mono-tabular shrink-0" style={{ color: 'var(--text-muted)' }}>
                    {file.size}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Right: Inline File Preview / Encrypted Blob View */}
          <div
            className="lg:col-span-7 p-5 sm:p-6 flex flex-col justify-between gap-5"
            style={{ backgroundColor: 'var(--bg-canvas)' }}
          >
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b" style={{ borderColor: 'var(--border-hairline)' }}>
                <span className="text-sm font-medium font-mono-tabular break-all" style={{ color: 'var(--text-primary)' }}>
                  {isLocked ? `${selectedFile.blobId}.bin` : selectedFile.name}
                </span>
                <span className="text-xs font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
                  {isLocked ? 'application/octet-stream' : `${selectedFile.mime} · ${selectedFile.size}`}
                </span>
              </div>

              {isLocked ? (
                <div className="space-y-4">
                  <p className="text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    Locked view: filenames, folder hierarchy, and file types are hidden inside an encrypted manifest. The server only stores opaque object IDs, random IVs, and byte counts.
                  </p>
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono-tabular">
                    <div className="space-y-0.5">
                      <dt style={{ color: 'var(--text-muted)' }}>R2 object key</dt>
                      <dd style={{ color: 'var(--text-primary)' }}>{selectedFile.blobId}</dd>
                    </div>
                    <div className="space-y-0.5">
                      <dt style={{ color: 'var(--text-muted)' }}>Per-file IV</dt>
                      <dd style={{ color: 'var(--text-primary)' }}>{selectedFile.ivShort}</dd>
                    </div>
                    <div className="space-y-0.5">
                      <dt style={{ color: 'var(--text-muted)' }}>Plaintext filename</dt>
                      <dd style={{ color: 'var(--text-primary)' }}>Hidden inside manifest</dd>
                    </div>
                    <div className="space-y-0.5">
                      <dt style={{ color: 'var(--text-muted)' }}>MIME type</dt>
                      <dd style={{ color: 'var(--text-primary)' }}>Opaque binary stream</dd>
                    </div>
                  </dl>
                </div>
              ) : selectedFile.kind === 'csv' && selectedFile.rows ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b" style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}>
                        <th className="py-2 pr-4 font-medium">Phase</th>
                        <th className="py-2 pr-4 font-medium">Deliverable</th>
                        <th className="py-2 font-medium">Window</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
                      {selectedFile.rows.map(([phase, deliverable, windowLabel]) => (
                        <tr key={phase} style={{ borderColor: 'var(--border-hairline)' }}>
                          <td className="py-2.5 pr-4 font-mono-tabular" style={{ color: 'var(--text-primary)' }}>
                            {phase}
                          </td>
                          <td className="py-2.5 pr-4" style={{ color: 'var(--text-secondary)' }}>
                            {deliverable}
                          </td>
                          <td className="py-2.5 font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
                            {windowLabel}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <pre
                  className={`text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words ${
                    selectedFile.kind === 'code' ? 'font-mono-tabular' : 'font-sans'
                  }`}
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {selectedFile.preview}
                </pre>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Real vaults support images, PDFs, Markdown, CSV, audio/video, and browser-side ZIP export.
              </span>
              <a
                href="/new"
                onClick={(e) => {
                  if (!shouldInterceptLink(e)) return;
                  e.preventDefault();
                  onNavigate('/new');
                }}
                className={buttonVariants({ size: 'sm', variant: 'outline' })}
              >
                <span>Create real vault</span>
                <ArrowRightIcon className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
