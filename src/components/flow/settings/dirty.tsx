'use client';

import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';

/** Editors tell the page when they hold edits that are not saved. The page asks before it lets the person leave. */
export const DirtyContext = createContext<(key: string, dirty: boolean) => void>(() => undefined);

export function useDirty(key: string, dirty: boolean): void {
  const set = useContext(DirtyContext);
  useEffect(() => {
    set(key, dirty);
    return () => set(key, false);
  }, [key, dirty, set]);
}

export const LEAVE_TEXT = 'You have changes that are not saved. Leave without saving?';

/** The bar under an editor: it shows only while there are edits. */
export function SaveBar({ dirty, busy, onSave, onDiscard, children }: { dirty: boolean; busy: boolean; onSave: () => void; onDiscard: () => void; children?: ReactNode }) {
  return (
    <div className="sticky bottom-4 mt-4 flex flex-wrap items-center gap-3 rounded-[11px] bg-side px-5 py-3 text-side-active">
      <span className="min-w-0 flex-1 text-sm">{children ?? (dirty ? 'You have changes that are not saved.' : 'Everything is saved.')}</span>
      {dirty && (
        <Button type="button" size="sm" variant="ghost" className="text-side-active hover:bg-side-box hover:text-side-active" onClick={onDiscard} disabled={busy}>
          Discard
        </Button>
      )}
      <Button type="button" size="sm" onClick={onSave} disabled={!dirty || busy}>
        {busy ? 'Saving…' : 'Save'}
      </Button>
    </div>
  );
}
