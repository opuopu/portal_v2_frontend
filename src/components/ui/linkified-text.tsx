import type { ReactNode } from 'react';
import { ExternalLink } from 'lucide-react';

const URL_RE = /https?:\/\/[^\s<>"]+/gi;
const OPENER: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

/** Sentence punctuation and a closing bracket that was never opened in the address stay outside the link. */
function trimUrl(url: string): string {
  const count = (s: string, c: string) => s.split(c).length - 1;
  let out = url;
  for (;;) {
    const last = out.slice(-1);
    const unmatched = !!OPENER[last] && count(out, last) > count(out, OPENER[last]);
    if (!unmatched && !".,;:!?'".includes(last)) return out;
    out = out.slice(0, -1);
  }
}

/** Message text with its plain http(s) addresses as links. Everything else stays text; no HTML is read from it. */
export function LinkifiedText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let from = 0;
  for (const m of text.matchAll(URL_RE)) {
    const url = trimUrl(m[0]);
    if (/^https?:\/\/$/i.test(url) || url.length < 8) continue;
    if (m.index > from) parts.push(text.slice(from, m.index));
    parts.push(
      <a key={m.index} href={url} target="_blank" rel="noopener noreferrer" className="text-link underline underline-offset-2 [overflow-wrap:anywhere]">
        {url}
        <ExternalLink aria-hidden className="ml-1 inline h-3 w-3 align-[-1px]" />
      </a>,
    );
    from = m.index + url.length;
  }
  if (from === 0) return text;
  if (from < text.length) parts.push(text.slice(from));
  return <>{parts}</>;
}
