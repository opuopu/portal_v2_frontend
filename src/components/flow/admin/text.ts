// Plain text in, plain lists out, for the Settings editors. No screen code here, so the rules can be tested alone.

/** One entry per line (`commas`: also split at commas). Empty entries go; a repeat (any case) is kept once. */
export function textToList(text: string, commas = false): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const piece of text.split(commas ? /[\r\n,]+/ : /\r?\n/)) {
    const v = piece.trim();
    const key = v.toLowerCase();
    if (!v || seen.has(key)) continue;
    seen.add(key);
    out.push(v);
  }
  return out;
}
export const listToLines = (list: string[]): string => list.join('\n');
export const listToCommas = (list: string[]): string => list.join(', ');

/** The same words, in the same order, once cleaned. Used to tell whether an editor has unsaved edits. */
export const sameList = (a: string[], b: string[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
