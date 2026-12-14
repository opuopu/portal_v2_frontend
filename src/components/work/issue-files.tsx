'use client';

import { useState } from 'react';
import { Paperclip, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { uploadAttachment } from '@/lib/update-sheet/files';
import { FileAttachment, useDownloadUrl } from '@/components/work/work-history';
import { openAttachment } from '@/lib/update-sheet/files';
import type { IssueFile } from '@/lib/work/v2';

// ADR 0080: files on an issue. Sales adds them when raising it; the person resolving it adds a screenshot as proof.

export const ISSUE_FILES_MAX = 10;
const MAX_BYTES = 25 * 1024 * 1024;
const DOCS = [
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
];
const IMAGES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const ACCEPT = [...IMAGES, ...DOCS].join(',');

export const acceptsIssueFile = (f: File, imagesOnly = false): boolean => (imagesOnly ? IMAGES : [...IMAGES, ...DOCS]).includes(f.type) && f.size <= MAX_BYTES;
export const hasImage = (files: File[]): boolean => files.some((f) => f.type.startsWith('image/'));

/** Uploads each file straight to S3 and returns what the issue endpoints take. */
export const uploadIssueFiles = async (files: File[]): Promise<Omit<IssueFile, 'proof'>[]> => {
  const out: Omit<IssueFile, 'proof'>[] = [];
  for (const f of files) out.push({ key: await uploadAttachment(f, 'ISSUE_ATTACHMENT'), name: f.name, contentType: f.type, size: f.size });
  return out;
};

/** Choose, drop or paste files; each one can be taken off again before sending. */
export function IssueFilePicker({
  files,
  onChange,
  imagesOnly = false,
  label,
  hint,
}: {
  files: File[];
  onChange: (files: File[]) => void;
  imagesOnly?: boolean;
  label: React.ReactNode;
  hint: string;
}) {
  const [over, setOver] = useState(false);
  const [skipped, setSkipped] = useState(0);
  const add = (list: File[]) => {
    const ok = list.filter((f) => acceptsIssueFile(f, imagesOnly));
    setSkipped(list.length - ok.length);
    if (ok.length) onChange([...files, ...ok].slice(0, ISSUE_FILES_MAX));
  };
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[14px] font-medium text-ink">{label}</span>
      <div
        data-issue-drop
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          add(Array.from(e.dataTransfer.files));
        }}
        onPaste={(e) => add(Array.from(e.clipboardData?.files ?? []))}
        className={cn('flex flex-col gap-2 rounded-lg border border-dashed border-line px-3 py-3 text-[13px] text-ink-2', over && 'border-accent bg-surface')}
      >
        <span>
          {hint} Drop {imagesOnly ? 'images' : 'images or files'} here, paste a screenshot, or{' '}
          <label className="cursor-pointer font-medium text-accent underline">
            choose files
            <input
              type="file"
              multiple
              accept={imagesOnly ? IMAGES.join(',') : ACCEPT}
              aria-label="Choose files"
              className="sr-only"
              onChange={(e) => {
                add(Array.from(e.target.files ?? []));
                e.target.value = '';
              }}
            />
          </label>
          .
        </span>
        {files.length > 0 && (
          <ul className="flex flex-wrap gap-1.5">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="inline-flex h-7 max-w-[220px] items-center gap-1 rounded-full bg-surface pr-1 pl-2.5 text-[12px] text-ink">
                <Paperclip aria-hidden className="h-3 w-3 shrink-0 text-ink-3" />
                <span className="truncate">{f.name}</span>
                <button
                  type="button"
                  aria-label={`Remove ${f.name}`}
                  onClick={() => onChange(files.filter((_, j) => j !== i))}
                  className="grid h-5 w-5 place-items-center rounded-full hover:bg-paper"
                >
                  <X aria-hidden className="h-3 w-3" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {skipped > 0 && (
          <span className="text-[12px] text-chip-danger-ink">
            {skipped === 1 ? 'One file was' : `${skipped} files were`} left out: {imagesOnly ? 'images only' : 'images, PDF, Word, Excel or text'}, 25 MB at most.
          </span>
        )}
      </div>
    </div>
  );
}

/** The files on an issue card: what Sales added, then the proof given when it was resolved. */
export function IssueFiles({ files }: { files?: IssueFile[] }) {
  if (!files?.length) return null;
  const added = files.filter((f) => !f.proof);
  const proof = files.filter((f) => f.proof);
  const row = (list: IssueFile[]) => (
    <div className="flex flex-wrap gap-2">
      {list.map((f) => (
        <FileAttachment key={f.key} a={{ ...f, id: f.key }} />
      ))}
    </div>
  );
  return (
    <div data-issue-files className="flex flex-col gap-2">
      {added.length > 0 && row(added)}
      {proof.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-[12px] font-medium text-chip-done-ink">Proof</span>
          {row(proof)}
        </div>
      )}
    </div>
  );
}

function Thumb({ file }: { file: IssueFile }) {
  const image = file.contentType.startsWith('image/');
  const q = useDownloadUrl(file.key);
  return (
    <button
      type="button"
      title={file.name}
      aria-label={`Open ${file.name}`}
      onClick={() => (image && q.data ? window.open(q.data, '_blank', 'noopener') : void openAttachment(file.key))}
      className="flex h-24 w-24 flex-col overflow-hidden rounded-lg bg-paper text-left shadow-card focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
    >
      <span className="flex min-h-0 flex-1 items-center justify-center bg-surface text-ink-3">
        {image && q.data ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={q.data} alt={file.name} className="h-full w-full object-cover" />
        ) : (
          <Paperclip aria-hidden className="h-5 w-5" />
        )}
      </span>
      <span className="block truncate px-1.5 py-0.5 text-[11px] text-ink">{file.name}</span>
    </button>
  );
}

/** T-350: the files of an issue as a small thumbnail grid, the proof under its own label. */
export function IssueThumbs({ files }: { files?: IssueFile[] }) {
  if (!files?.length) return null;
  const grid = (list: IssueFile[]) => (
    <div className="flex flex-wrap gap-2">
      {list.map((f) => (
        <Thumb key={f.key} file={f} />
      ))}
    </div>
  );
  const added = files.filter((f) => !f.proof);
  const proof = files.filter((f) => f.proof);
  return (
    <>
      {added.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h3 className="text-[12px] font-medium text-ink-2">Attachments ({added.length})</h3>
          {grid(added)}
        </section>
      )}
      {proof.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h3 className="text-[12px] font-medium text-chip-done-ink">Proof ({proof.length})</h3>
          {grid(proof)}
        </section>
      )}
    </>
  );
}
