'use client';

import Link from 'next/link';
import { useState } from 'react';
import { CircleCheck, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';

// T-376 / ADR 0100: the one bold part of every dashboard. Short sentences about what this person must do next, the most
// urgent first. Each row is a group ("5 tickets wait for your reply"), so a busy day is still three rows; the rest is
// one click away. The numbers come from the answer the page already has.

export type Need = {
  key: string;
  icon: LucideIcon;
  /** Rows at zero are left out. */
  count: number;
  text: string;
  detail?: string | null;
  /** The button. "See all N" when not given. */
  action?: string;
  href?: string;
  onSelect?: () => void;
};

const SHOWN = 3;
export const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function NeedsNow({ needs, quiet = 'Nothing needs you right now. New work shows here first.' }: { needs: Need[]; quiet?: string }) {
  const [all, setAll] = useState(false);
  const open = needs.filter((n) => n.count > 0);
  if (open.length === 0) {
    return (
      <section aria-label="Needs you now" data-needs="none" className="flex items-center gap-3 rounded-[28px] bg-done-tint px-5 py-4 text-done-text">
        <CircleCheck aria-hidden className="h-6 w-6 shrink-0" />
        <p className="text-base font-semibold">{quiet}</p>
      </section>
    );
  }
  const rows = all ? open : open.slice(0, SHOWN);
  return (
    <section aria-labelledby="needs-heading" data-needs={open.length} className="rounded-[28px] bg-sun p-4 sm:p-5">
      <h2 id="needs-heading" className="px-1 pb-3 text-xl font-semibold text-ink">
        Needs you now
      </h2>
      <ul className="flex flex-col gap-2">
        {rows.map((n, i) => {
          const label = n.action ?? (n.count === 1 ? 'Open' : `See all ${n.count}`);
          const name = `${label}: ${n.text}`;
          const variant = i === 0 ? 'default' : 'outline';
          const href = n.href ?? '#';
          return (
            <li key={n.key} data-need={n.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-paper px-4 py-3">
              <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sun text-sun-ink">
                <n.icon strokeWidth={1.75} className="h-5 w-5" />
              </span>
              <span className="min-w-0 flex-1 basis-[180px]">
                <span className="block text-base font-semibold break-words text-ink">{n.text}</span>
                {n.detail && <span className="block text-sm break-words text-ink-2">{n.detail}</span>}
              </span>
              {n.onSelect ? (
                <Button type="button" variant={variant} aria-label={name} onClick={n.onSelect}>
                  {label}
                </Button>
              ) : (
                <Button asChild variant={variant}>
                  {href.startsWith('#') ? (
                    <a href={href} aria-label={name}>
                      {label}
                    </a>
                  ) : (
                    <Link href={href} aria-label={name}>
                      {label}
                    </Link>
                  )}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {open.length > SHOWN && (
        <div className="pt-3 text-center">
          <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)} className="rounded-md px-3 py-1.5 text-sm font-semibold text-brand-pressed underline underline-offset-4 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35">
            {all ? 'Show less' : `Show ${open.length - SHOWN} more`}
          </button>
        </div>
      )}
    </section>
  );
}
