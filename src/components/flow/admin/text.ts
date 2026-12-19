// Plain text in, plain lists out, for the Settings editors. No screen code here, so the rules can be tested alone.

export type TaskLine = { part: string; task: string };

/** One task per line as "Part: Task". */
export const tasksToText = (tasks: TaskLine[]): string => tasks.map((t) => `${t.part}: ${t.task}`).join('\n');

/** Lines back to tasks. A line without a colon, or with an empty side, is not a task: its number (from 1) is in `bad`. Blank lines are skipped. */
export function textToTasks(text: string): { tasks: TaskLine[]; bad: number[] } {
  const tasks: TaskLine[] = [];
  const bad: number[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const at = line.indexOf(':');
    const part = at > 0 ? line.slice(0, at).trim() : '';
    const task = at > 0 ? line.slice(at + 1).trim() : '';
    if (part && task) tasks.push({ part, task });
    else bad.push(i + 1);
  });
  return { tasks, bad };
}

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
