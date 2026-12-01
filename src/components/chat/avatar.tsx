'use client';

import { useRef, useState } from 'react';
import { Camera } from 'lucide-react';
import { initialsOf } from '@/lib/chat/format';
import { uploadPhoto } from '@/lib/chat/photo';
import { cn } from '@/lib/utils';
import { useLink } from './attachment-view';

/**
 * A round photo, read through a short-lived private link (T-142). No photo, or one that cannot be
 * opened: the initials, as before. Size and text size come from `className`.
 */
export function Avatar({ name, photoKey, className }: { name: string; photoKey?: string | null; className?: string }) {
  return (
    <span aria-hidden className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-2 font-medium text-ink-2', className)}>
      {photoKey ? <Photo photoKey={photoKey} name={name} /> : initialsOf(name)}
    </span>
  );
}

/** Only rendered when there is a photo, so places without photos need no query client. */
function Photo({ photoKey, name }: { photoKey: string; name: string }) {
  const [broken, setBroken] = useState<string | null>(null);
  const link = useLink(photoKey);
  if (!link.data || broken === link.data) return <>{initialsOf(name)}</>;
  // A short-lived private link, so the Next.js image optimiser is not used.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={link.data} alt="" className="h-full w-full object-cover" onError={() => setBroken(link.data ?? null)} />;
}

/**
 * A large photo with "Change photo" and "Remove photo" for the person allowed to change it. The picked
 * image is cropped square in the browser, uploaded, then handed to `onSave`; null removes it.
 */
export function PhotoEditor({
  name,
  photoKey,
  canEdit,
  onSave,
  className = 'h-[120px] w-[120px] text-4xl',
  label = 'photo',
}: {
  name: string;
  photoKey?: string | null;
  canEdit: boolean;
  onSave: (key: string | null) => Promise<unknown>;
  className?: string;
  label?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'This did not work. Try again.');
    } finally {
      setBusy(false);
    }
  };

  if (!canEdit) return <Avatar name={name} photoKey={photoKey} className={className} />;
  return (
    <div className="flex flex-col items-center">
      <button type="button" aria-label={`Change ${label}`} disabled={busy} className="group relative rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onClick={() => input.current?.click()}>
        <Avatar name={name} photoKey={photoKey} className={className} />
        <span aria-hidden className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-full bg-ink/50 text-xs text-white opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100">
          <Camera className="h-5 w-5" />
          {busy ? 'Saving…' : photoKey ? 'Change' : 'Add'}
        </span>
      </button>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void run(async () => onSave(await uploadPhoto(file)));
        }}
      />
      {photoKey && (
        <button type="button" disabled={busy} className="mt-2 text-sm text-ink-2 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring" onClick={() => void run(() => onSave(null))}>
          {`Remove ${label}`}
        </button>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
    </div>
  );
}
