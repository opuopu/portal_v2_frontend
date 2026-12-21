'use client';

import { useEffect, useId, useState } from 'react';
import { Input } from '@/components/ui/input';
import { BDT_PROFILE_MIN, useBdtProfileSearch } from '@/lib/flow/api';
import type { Unit } from '@/lib/flow/types';
import { cn } from '@/lib/utils';

const TYPING_MS = 250;

/** ADR 0104: nobody in BDT sees a list of profiles. They type a name, and only the profiles that match are suggested. */
export function BdtProfilePicker({ id, value, onChange }: { id: string; value: Unit | null; onChange: (p: Unit | null) => void }) {
  const list = useId();
  const [text, setText] = useState(value?.name ?? '');
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const typed = text.trim();
  useEffect(() => {
    const t = window.setTimeout(() => setTerm(typed), TYPING_MS);
    return () => window.clearTimeout(t);
  }, [typed]);
  const search = useBdtProfileSearch(value ? '' : term);
  const asked = open && !value && typed.length >= BDT_PROFILE_MIN;
  const ready = asked && term === typed;
  const hits = ready ? (search.data ?? []) : [];

  const pick = (p: Unit) => {
    setText(p.name);
    setOpen(false);
    onChange(p);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && asked) {
      // Closes the suggestions, not the dialog around the form.
      e.nativeEvent.stopImmediatePropagation();
      setOpen(false);
    } else if (hits.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      setAt((i) => (i + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length);
    } else if (e.key === 'Enter' && hits[at]) {
      e.preventDefault();
      pick(hits[at]);
    }
  };

  return (
    <div className="relative">
      <Input
        id={id}
        role="combobox"
        aria-expanded={hits.length > 0}
        aria-controls={list}
        aria-autocomplete="list"
        aria-activedescendant={hits[at] ? `${list}-${at}` : undefined}
        autoComplete="off"
        maxLength={100}
        placeholder="Type the profile name"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setAt(0);
          setOpen(true);
          if (value) onChange(null);
        }}
        onBlur={() => setOpen(false)}
        onKeyDown={onKey}
      />
      {asked && (hits.length > 0 || (ready && !search.isPending)) && (
        <div className="absolute top-full left-0 z-20 mt-1 w-full rounded-lg border border-line bg-paper p-1 shadow-md">
          {hits.length === 0 ? (
            <p role="status" className="px-2.5 py-2 text-sm text-ink-2">
              {search.isError ? 'Could not search. Try again.' : 'No profile matches.'}
            </p>
          ) : (
            <ul id={list} role="listbox" aria-label="Profiles" className="max-h-60 overflow-y-auto">
              {hits.map((p, i) => (
                <li
                  key={p.id}
                  id={`${list}-${i}`}
                  role="option"
                  aria-selected={i === at}
                  // Keeps the focus in the field, so its blur does not close the list first.
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setAt(i)}
                  onClick={() => pick(p)}
                  className={cn('cursor-pointer rounded-md px-2.5 py-2 text-sm [overflow-wrap:anywhere]', i === at && 'bg-subtle')}
                >
                  {p.name}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
