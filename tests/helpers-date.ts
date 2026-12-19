import { fireEvent, screen, within } from '@testing-library/react';

/** Opens a date picker by its label, goes `next` months ahead, and picks the day (and the time, as "10:30 AM"). */
export function pickDate(label: string, day: number, opts: { next?: number; time?: string } = {}) {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${label}(:|$)`) }));
  const box = within(screen.getByRole('dialog', { name: `Choose: ${label}` }));
  for (let i = 0; i < (opts.next ?? 0); i += 1) fireEvent.click(box.getByRole('button', { name: /next month/i }));
  const cell = box.getAllByRole('button').find((b) => b.textContent === String(day) && b.closest('.rdp-day'));
  if (!cell) throw new Error(`No day ${day} in the calendar`);
  fireEvent.click(cell);
  if (opts.time) fireEvent.click(box.getByRole('button', { name: opts.time }));
}
