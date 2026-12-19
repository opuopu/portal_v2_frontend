// ADR 0102 §7: the words an Operation Draft or Delivery may not hold, checked before it is sent. The same rules as the
// server's (Flow/flow.words.ts), which has the last word; here each match also keeps its place, to mark it in the text.

const EMAIL_FOUND = 'an email address';
const PHONE_FOUND = 'a phone number';

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const URL_RE = /(?:https?:\/\/|www\.)\S+/gi;
const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi;
// Numbers that are not phone numbers: ids, dates, times, prices, sizes, and order or ticket numbers.
const NOT_PHONES: RegExp[] = [
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
  /\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b/g,
  /\b\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b/g,
  /\b\d{1,2}:\d{2}(?::\d{2})?\b/g,
  /(?:[$€£৳]|\b(?:usd|bdt|eur|gbp|tk|rs)\.?)\s*\d[\d,]*(?:\.\d+)?/gi,
  /\d[\d,]*(?:\.\d+)?\s*(?:%|(?:usd|bdt|eur|gbp|tk|taka|dollars?|px|kb|mb|gb|ms)\b)/gi,
  /(?:#|\b(?:order|invoice|ticket|ref|id)\b\.?\s*(?:number|no\.?|id)?\s*[:#-]?\s*)\d[\d-]*/gi,
];
const PHONE_RE = /(?<![\w#/])(?<!\w[-.])\+?\(?\d(?:[\s().-]{0,2}\d){6,14}(?![-.]?\d)(?![a-z_])/gi;

export type Restricted = { found: string[]; marks: [start: number, end: number][] };
export const CLEAN: Restricted = { found: [], marks: [] };

/** What may not be sent, and where it is. `allow` is the project's order numbers, never read as a phone number. */
export function findRestricted(text: string, words: readonly string[], allow: readonly string[] = []): Restricted {
  const found: string[] = [];
  const marks: [number, number][] = [];
  const take = (name: string, hits: RegExpMatchArray[]) => {
    if (!hits.length) return;
    if (!found.includes(name)) found.push(name);
    for (const m of hits) marks.push([m.index ?? 0, (m.index ?? 0) + m[0].length]);
  };
  for (const raw of words) {
    const w = raw.toLowerCase().replace(/\s+/g, ' ').trim();
    if (w) take(w, [...text.matchAll(new RegExp(`(?<![a-z0-9])${escapeRe(w).replace(/ /g, '\\s+')}(?![a-z0-9])`, 'gi'))]);
  }
  // Taken out with spaces of the same length, so every place in the text stays where it was.
  const blank = (s: string) => ' '.repeat(s.length);
  let rest = text.replace(URL_RE, blank);
  take(EMAIL_FOUND, [...rest.matchAll(EMAIL_RE)]);
  for (const a of allow) if (a.trim().length >= 4) rest = rest.split(a.trim()).join(blank(a.trim()));
  for (const re of NOT_PHONES) rest = rest.replace(re, blank);
  take(
    PHONE_FOUND,
    [...rest.matchAll(PHONE_RE)].filter((m) => {
      const digits = m[0].replace(/\D/g, '').length;
      return digits <= 15 && digits >= (m[0].startsWith('+') ? 8 : 10);
    }),
  );
  return { found, marks };
}

/** The words named in the server's refusal, "Remove these before you send it: gmail, a phone number."; null for any other line. */
export function refusedWords(message: string): string[] | null {
  const m = /^Remove these before you send it: (.+)\.$/.exec(message);
  return m ? m[1].split(', ') : null;
}

/** The text cut into plain and marked pieces, in order. */
export function segments(text: string, marks: Restricted['marks']): { text: string; marked: boolean }[] {
  const out: { text: string; marked: boolean }[] = [];
  let at = 0;
  for (const [start, end] of [...marks].sort((a, b) => a[0] - b[0])) {
    if (end <= at) continue;
    const from = Math.max(start, at);
    if (from > at) out.push({ text: text.slice(at, from), marked: false });
    out.push({ text: text.slice(from, end), marked: true });
    at = end;
  }
  if (at < text.length) out.push({ text: text.slice(at), marked: false });
  return out;
}
