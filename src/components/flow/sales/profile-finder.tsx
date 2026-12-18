'use client';

import { useEffect, useState } from 'react';
import { TakeOverDialog } from '@/components/shifts/shift-card';
import { Button } from '@/components/ui/button';
import { ProfileMark } from '@/components/ui/display';
import { ErrorState, Skeleton } from '@/components/ui/feedback';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api';
import { PROFILE_SEARCH_MIN, useProfileSearch } from '@/lib/flow/api';
import type { ProfileHit } from '@/lib/flow/types';
import { Box } from '../parts';

/** The server allows 20 searches a minute, so it is asked only when the typing stops. */
const TYPING_MS = 400;

/** "Add a profile" (ADR 0102 §8): nobody sees a list of profiles; they type a name and get the few they may take. */
export function ProfileFinder({ mine, busy, limited, onAdd }: { /** Already on the shift, or picked for it. */ mine: string[]; busy: boolean; limited: boolean; onAdd: (hit: ProfileHit) => void }) {
  const [text, setText] = useState('');
  const [term, setTerm] = useState('');
  const [taking, setTaking] = useState<ProfileHit | null>(null);
  const typed = text.trim().replace(/\s+/g, ' ');
  const enough = typed.length >= PROFILE_SEARCH_MIN;
  useEffect(() => {
    const t = window.setTimeout(() => setTerm(typed), TYPING_MS);
    return () => window.clearTimeout(t);
  }, [typed]);
  const search = useProfileSearch(term);
  const waiting = term !== typed || search.isPending;

  return (
    <Box title="Add a profile">
      <Input
        type="search"
        aria-label="Profile name"
        placeholder={`Type at least ${PROFILE_SEARCH_MIN} letters of the name`}
        autoComplete="off"
        maxLength={100}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {enough && (
        <div className="mt-3" aria-live="polite">
          {waiting ? (
            <Skeleton className="h-12 w-full" />
          ) : search.isError ? (
            <ErrorState text={search.error instanceof ApiError && search.error.status === 429 ? 'Too many searches. Wait a while and try again.' : 'Could not search. Try again.'} onRetry={() => void search.refetch()} />
          ) : search.data.length === 0 ? (
            <p className="text-ink-2">{limited ? 'No profile found. Your Leader has limited the profiles you can take.' : 'No profile found. Check the name.'}</p>
          ) : (
            <ul aria-label="Profiles found" className="divide-y divide-line">
              {search.data.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-3 py-2.5">
                  <ProfileMark name={p.name} />
                  <span className="min-w-0 flex-1">
                    <b className="block font-medium [overflow-wrap:anywhere]">{p.name}</b>
                    {p.state === 'TAKEN' && <small className="f-small">Someone else has it</small>}
                  </span>
                  {p.state === 'MINE' || mine.includes(p.id) ? (
                    <span className="text-ink-2">Added</span>
                  ) : p.state === 'TAKEN' ? (
                    <Button type="button" variant="outline" size="sm" disabled={busy} aria-label={`Take over ${p.name}`} onClick={() => setTaking(p)}>
                      Take over
                    </Button>
                  ) : (
                    <Button type="button" size="sm" disabled={busy} aria-label={`Add ${p.name}`} onClick={() => onAdd(p)}>
                      Add
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {taking && (
        <TakeOverDialog
          profile={taking}
          pending={busy}
          onClose={() => setTaking(null)}
          onConfirm={() => {
            onAdd(taking);
            setTaking(null);
          }}
        />
      )}
    </Box>
  );
}
