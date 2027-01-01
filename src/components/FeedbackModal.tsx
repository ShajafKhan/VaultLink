import { type FormEvent, useState } from 'react';
import { AUTHOR_PROFILE } from '../shared/seo';
import { Modal } from './Modal';
import { Button } from './ui/button';

export type FeedbackCategory = 'bug' | 'idea' | 'trust' | 'confusing' | 'other';

interface FeedbackModalProps {
  open: boolean;
  onClose: () => void;
}

const CATEGORY_OPTIONS: readonly { value: FeedbackCategory; label: string; issueLabel: string }[] = [
  { value: 'bug', label: 'Something broke or felt slow', issueLabel: 'Bug report' },
  { value: 'idea', label: 'Feature idea or workflow request', issueLabel: 'Feature idea' },
  { value: 'trust', label: 'Security, privacy, or wording question', issueLabel: 'Security / privacy question' },
  { value: 'confusing', label: 'Confusing step or UI friction', issueLabel: 'UX friction' },
  { value: 'other', label: 'Other feedback', issueLabel: 'Feedback' },
];

export function FeedbackModal({ open, onClose }: FeedbackModalProps) {
  const [category, setCategory] = useState<FeedbackCategory>('idea');
  const [note, setNote] = useState('');

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const selected = CATEGORY_OPTIONS.find((opt) => opt.value === category) ?? CATEGORY_OPTIONS[1];
    const trimmedNote = note.trim();
    const title = `[${selected.issueLabel}] VaultLink feedback`;
    const bodyLines = [
      `Category: ${selected.label}`,
      '',
      trimmedNote || '(Describe what you were trying to do and what happened.)',
      '',
      '---',
      'Reminder: Do not include vault links, passphrases, or filenames.',
    ];
    const params = new URLSearchParams({
      title,
      body: bodyLines.join('\n'),
    });
    const issueUrl = `${AUTHOR_PROFILE.repoUrl}/issues/new?${params.toString()}`;
    window.open(issueUrl, '_blank', 'noopener,noreferrer');
    handleClose();
  }

  function handleClose() {
    setNote('');
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Share feedback"
      description="Help improve VaultLink by opening a pre-filled GitHub Issue. Do not include vault links, passphrases, or filenames."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="feedback-category"
            className="block text-xs font-medium mb-1.5"
            style={{ color: 'var(--text-secondary)' }}
          >
            Category
          </label>
          <select
            id="feedback-category"
            value={category}
            onChange={(e) => setCategory(e.target.value as FeedbackCategory)}
            className="w-full px-3 min-h-[44px] radius-token border text-sm"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            {CATEGORY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="feedback-note"
            className="block text-xs font-medium mb-1.5"
            style={{ color: 'var(--text-secondary)' }}
          >
            Optional note (max 500 characters)
          </label>
          <textarea
            id="feedback-note"
            rows={3}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full px-3 py-2.5 radius-token border text-sm resize-y"
            style={{
              backgroundColor: 'var(--bg-canvas)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
            placeholder="What were you trying to do, and what happened? (No vault URLs or passphrases.)"
          />
        </div>

        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Submitting opens a new tab to GitHub Issues with your note pre-filled. Nothing is sent from VaultLink directly.
        </p>

        <div
          className="flex items-center justify-end gap-3 pt-4 border-t"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <Button variant="outline" onClick={handleClose}>
            Cancel
          </Button>
          <Button type="submit">Continue to GitHub</Button>
        </div>
      </form>
    </Modal>
  );
}
