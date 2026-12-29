'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { checkNumber, clientHref, type NumberCheck } from '@/lib/direct-clients/admin-api';
import { COUNTRIES, countryName, dialCode, flagOf, phoneError, splitInternational, tooLong, type PhoneValue } from '@/lib/direct-clients/phone';
import { cn } from '@/lib/utils';

type Props = {
  id: string;
  value: PhoneValue;
  onChange: (value: PhoneValue) => void;
  disabled?: boolean;
  /** An error from the caller (a refused save). */
  error?: string;
  /** The client being edited: its own number is not a duplicate. */
  selfId?: string;
  /** Told when the server says the number belongs to someone else (or no longer does). */
  onDuplicate?: (duplicate: boolean) => void;
  /** Ask the server about duplicates on blur. Off for a test message. */
  check?: boolean;
  /** Show the message even before the field was left. */
  showError?: boolean;
};

function CountryPicker({ value, onChange, disabled }: { value: PhoneValue['country']; onChange: (c: PhoneValue['country']) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);
  const q = search.trim().toLowerCase();
  const found = q ? COUNTRIES.filter((c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase() === q || c.dial.includes(q)) : COUNTRIES;
  const pick = (c: PhoneValue['country']) => {
    onChange(c);
    setOpen(false);
    setSearch('');
  };
  return (
    <div
      ref={box}
      className="relative shrink-0"
      // Escape closes the list only, not the dialog around it.
      onKeyDown={(e) => {
        if (open && e.key === 'Escape') {
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        disabled={disabled}
        aria-label={`Country: ${countryName(value)} ${dialCode(value)}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex h-[42px] items-center gap-1.5 rounded-md border border-input bg-background px-2.5 text-sm text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 disabled:bg-subtle disabled:opacity-60"
      >
        <span aria-hidden>{flagOf(value)}</span>
        {dialCode(value)}
        <ChevronDown aria-hidden className="h-4 w-4 text-ink-2" />
      </button>
      {open && (
        <div className="absolute top-full left-0 z-40 mt-1 w-72 max-w-[80vw] rounded-lg bg-paper p-2 shadow-md">
          <Input
            autoFocus
            aria-label="Search country"
            placeholder="Search country or code"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              if (found[0]) pick(found[0].code);
            }}
          />
          <ul role="listbox" aria-label="Countries" className="mt-1 max-h-56 overflow-y-auto">
            {found.map((c) => (
              <li key={c.code} role="option" aria-selected={c.code === value}>
                <button type="button" onClick={() => pick(c.code)} className={cn('flex h-10 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-surface-2', c.code === value && 'bg-brand-soft')}>
                  <span aria-hidden>{flagOf(c.code)}</span>
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                  <span className="text-ink-2">{c.dial}</span>
                </button>
              </li>
            ))}
            {found.length === 0 && <li className="px-2 py-2 text-sm text-ink-2">No country found</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Country picker plus number. A pasted +44… or 0044… picks the country itself. */
export function PhoneInput({ id, value, onChange, disabled, error, selfId, onDuplicate, check = true, showError }: Props) {
  const [touched, setTouched] = useState(false);
  const [server, setServer] = useState<{ key: string; result: NumberCheck } | null>(null);
  const key = `${value.country} ${value.number}`;
  const latest = useRef(key);
  useEffect(() => {
    latest.current = key;
  }, [key]);
  const result = server?.key === key ? server.result : null;
  const duplicate = result?.duplicate && result.duplicate.clientId !== selfId ? result.duplicate : null;
  const local = touched || showError || tooLong(value) ? phoneError(value) : '';
  const message = error || local || (result && !result.valid ? (result.error ?? '') : '');

  const set = (next: PhoneValue) => {
    onDuplicate?.(false);
    onChange(next);
  };

  const blur = async () => {
    setTouched(true);
    const next = splitInternational(value.number) ?? value;
    if (next !== value) set(next);
    if (!check || !next.number.trim() || phoneError(next)) return;
    const asked = `${next.country} ${next.number}`;
    latest.current = asked;
    try {
      const answer = await checkNumber(next);
      if (latest.current !== asked) return;
      setServer({ key: asked, result: answer });
      onDuplicate?.(!!answer.duplicate && answer.duplicate.clientId !== selfId);
    } catch {
      // The save checks the number again, so a failed early check says nothing.
    }
  };

  return (
    <div className="space-y-1">
      <div className="flex gap-2">
        <CountryPicker value={value.country} disabled={disabled} onChange={(country) => set({ ...value, country })} />
        <Input
          id={id}
          type="tel"
          inputMode="tel"
          autoComplete="off"
          disabled={disabled}
          value={value.number}
          aria-invalid={!!message || !!duplicate}
          className="min-w-0 flex-1"
          onChange={(e) => set({ ...value, number: e.target.value })}
          onPaste={(e) => {
            const split = splitInternational(e.clipboardData.getData('text'));
            if (!split) return;
            e.preventDefault();
            set(split);
          }}
          onBlur={() => void blur()}
        />
      </div>
      {message && (
        <p role="alert" className="text-xs text-chip-danger-ink">
          {message}
        </p>
      )}
      {!message && duplicate && (
        <p role="alert" className="text-xs text-chip-danger-ink">
          This number already belongs to {duplicate.label}.{' '}
          <Link href={clientHref(duplicate.clientId)} className="font-semibold underline">
            Open that client
          </Link>
        </p>
      )}
    </div>
  );
}
