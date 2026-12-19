'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays } from 'lucide-react';
import { DayPicker } from 'react-day-picker';
import 'react-day-picker/style.css';
import { cn } from '@/lib/utils';

// One calendar for every date on the order and meeting forms, in the portal's own colours. Values are plain strings:
// a day is YYYY-MM-DD, a day with a time is YYYY-MM-DDTHH:mm. The caller decides the time zone.

const pad = (n: number) => String(n).padStart(2, '0');
const toDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromDay = (s: string | undefined) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s ?? '');
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : undefined;
};
/** This moment on this computer's clock, as a value of the picker. */
export const localNow = (d = new Date()) => `${toDay(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

const dayText = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const timeText = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
};
const TIMES = Array.from({ length: 96 }, (_, i) => `${pad(Math.floor(i / 4))}:${pad((i % 4) * 15)}`);

type Props = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Nothing before this day, or this moment when there is a time. */
  min?: string;
  /** Nothing after this day. */
  max?: string;
  /** Also pick a time, in steps of 15 minutes. */
  time?: boolean;
  id?: string;
  invalid?: boolean;
  className?: string;
};

export function DatePicker({ label, value, onChange, min, max, time = false, id, invalid, className }: Props) {
  const [open, setOpen] = useState(false);
  // A day picked before its time; the value is only given out when both are there.
  const [half, setHalf] = useState('');
  const button = useRef<HTMLButtonElement>(null);
  const day = value.slice(0, 10) || half;
  const clock = value.slice(11, 16);
  const date = fromDay(day);
  const text = !date ? (time ? 'Pick a date and time' : 'Pick a date') : `${dayText.format(date)}${time ? (clock ? `, ${timeText(clock)}` : ', pick a time') : ''}`;
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  const pickDay = (d: Date | undefined) => {
    if (!d) return;
    const next = toDay(d);
    if (!time) {
      onChange(next);
      return close();
    }
    if (clock) onChange(`${next}T${clock}`);
    else setHalf(next);
  };
  const pickTime = (t: string) => {
    onChange(`${day}T${t}`);
    setHalf('');
    close();
  };
  return (
    <>
      <button
        ref={button}
        id={id}
        type="button"
        aria-label={date ? `${label}: ${text}` : label}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-invalid={invalid || undefined}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          'flex h-10 w-full items-center gap-2 rounded-lg border border-[var(--field-line)] bg-paper px-3 text-left text-sm text-ink hover:border-leaf focus-visible:border-leaf focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 data-invalid:border-late',
          open && 'border-leaf',
          className,
        )}
      >
        <CalendarDays aria-hidden className="h-4 w-4 shrink-0 text-brand" />
        <span className={cn('truncate', !date && 'text-ink-3')}>{text}</span>
      </button>
      {open && (
        <Panel label={label} anchor={button} onClose={() => setOpen(false)}>
          <div>
            <DayPicker
              className="portal-rdp portal-rdp-one"
              mode="single"
              required={false}
              weekStartsOn={0}
              defaultMonth={date ?? fromDay(min)}
              selected={date}
              onSelect={(d) => pickDay(d ?? date)}
              disabled={[...(min ? [{ before: fromDay(min)! }] : []), ...(max ? [{ after: fromDay(max)! }] : [])]}
            />
            {!time && value && (
              <button
                type="button"
                className="f-link mt-1 text-sm"
                onClick={() => {
                  onChange('');
                  close();
                }}
              >
                Clear the date
              </button>
            )}
          </div>
          {time && <Times day={day} value={clock} min={min} onPick={pickTime} />}
        </Panel>
      )}
    </>
  );
}

function Times({ day, value, min, onPick }: { day: string; value: string; min?: string; onPick: (t: string) => void }) {
  const list = useRef<HTMLDivElement>(null);
  // Opens at the chosen time, or at the start of the working day.
  useLayoutEffect(() => {
    const box = list.current;
    const at = box?.querySelector<HTMLElement>(`[data-time="${value && TIMES.includes(value) ? value : '10:00'}"]`);
    if (box && at) box.scrollTop = at.offsetTop - box.offsetTop;
  }, [value]);
  return (
    <div ref={list} role="group" aria-label="Time of day" className="flex h-[292px] w-[104px] shrink-0 [scrollbar-width:thin] flex-col gap-0.5 overflow-y-auto border-l border-line pl-2">
      {TIMES.map((t) => (
        <button
          key={t}
          type="button"
          data-time={t}
          aria-pressed={t === value}
          disabled={!day || (!!min && `${day}T${t}` <= min)}
          onClick={() => onPick(t)}
          className={cn(
            'shrink-0 rounded-md px-2 py-1.5 text-left text-[13px] tabular-nums focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 disabled:opacity-35',
            t === value ? 'bg-primary font-medium text-primary-foreground' : 'text-ink enabled:hover:bg-brand-soft',
          )}
        >
          {timeText(t)}
        </button>
      ))}
    </div>
  );
}

/** Floats next to its button, above it when there is no room below, so neither a dialog nor the page edge cuts it. */
function Panel({ label, anchor, onClose, children }: { label: string; anchor: React.RefObject<HTMLButtonElement | null>; onClose: () => void; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useLayoutEffect(() => {
    const place = () => {
      const a = anchor.current?.getBoundingClientRect();
      const el = box.current;
      if (!a || !el) return;
      const gap = 6;
      const below = a.bottom + gap + el.offsetHeight <= window.innerHeight - 8;
      el.style.top = `${Math.max(8, below ? a.bottom + gap : a.top - gap - el.offsetHeight)}px`;
      el.style.left = `${Math.max(8, Math.min(a.left, window.innerWidth - el.offsetWidth - 8))}px`;
    };
    place();
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !anchor.current?.contains(t)) close.current();
    };
    // Caught first, so Escape closes the calendar and not the dialog under it.
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close.current();
      anchor.current?.focus();
    };
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    document.addEventListener('mousedown', down);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      document.removeEventListener('mousedown', down);
      window.removeEventListener('keydown', key, true);
    };
  }, [anchor]);
  return createPortal(
    <div ref={box} role="dialog" aria-label={`Choose: ${label}`} className="page-theme fixed z-50 flex max-w-[calc(100vw-16px)] gap-3 rounded-2xl border border-line bg-paper p-3 shadow-md">
      {children}
    </div>,
    document.body,
  );
}
