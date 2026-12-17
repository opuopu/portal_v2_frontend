// One way to write a date and time on every page: "Today, 3:41 PM", "Yesterday, 9:05 AM", "Mon 14 Dec, 5:30 PM".

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** The day on its own: "Today", "Yesterday", "Mon 14 Dec", and the year when it is not this year. */
export function niceDay(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (sameDay(d, now)) return 'Today';
  if (sameDay(d, new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return 'Yesterday';
  const year = d.getFullYear() === now.getFullYear() ? '' : ` ${d.getFullYear()}`;
  const day = d.toLocaleDateString('en-GB', { weekday: 'short' });
  return `${day} ${d.getDate()} ${d.toLocaleDateString('en-US', { month: 'short' })}${year}`;
}

export const niceWhen = (iso: string, now?: Date): string =>
  `${niceDay(iso, now)}, ${new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
