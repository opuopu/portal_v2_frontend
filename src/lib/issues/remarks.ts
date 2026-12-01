// Quick remarks a sales person taps when raising an issue. Short, plain, one tap each.

export type Risk = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export const QUICK_REMARKS: readonly { key: string; text: string; risk: Risk }[] = [
  { key: 'update', text: 'Need an update', risk: 'LOW' },
  { key: 'no-update', text: 'No update for a long time', risk: 'MEDIUM' },
  { key: 'quick-update', text: 'Need a quick update, or this may become serious', risk: 'HIGH' },
  { key: 'no-response', text: 'No response from the dev team for a long time', risk: 'HIGH' },
  { key: 'client-waiting', text: 'Client is waiting for a reply', risk: 'MEDIUM' },
  { key: 'deadline', text: 'Deadline is at risk', risk: 'HIGH' },
];

const ORDER: Risk[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

/** The highest risk among the picked remarks, or null when none is picked. */
export const suggestedRisk = (picked: string[]): Risk | null => {
  const risks = QUICK_REMARKS.filter((r) => picked.includes(r.key)).map((r) => r.risk);
  if (risks.length === 0) return null;
  return risks.reduce((a, b) => (ORDER.indexOf(b) > ORDER.indexOf(a) ? b : a));
};

export const SUMMARY_MAX = 2000;

/** The summary sent to the server: picked remarks first, then the typed note. */
export const buildSummary = (picked: string[], note: string): string => {
  const parts = QUICK_REMARKS.filter((r) => picked.includes(r.key)).map((r) => r.text);
  const typed = note.trim();
  if (typed) parts.push(typed);
  return parts.join('. ').slice(0, SUMMARY_MAX);
};
