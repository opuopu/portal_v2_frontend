import { Loader2 } from 'lucide-react';

/** The whole-screen wait while the session or the home page is decided: centred in the window, not in a corner. */
export function ScreenLoading({ text = 'Loading…' }: { text?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex min-h-dvh w-full flex-col items-center justify-center gap-3 bg-page text-ink-2">
      <Loader2 aria-hidden="true" className="h-6 w-6 animate-spin text-accent" />
      <p className="text-sm">{text}</p>
    </div>
  );
}
