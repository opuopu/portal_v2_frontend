import type { ProjectHead } from '@/lib/work/v2';

// The project list sidebar: its width (remembered per user) and the words on a row.

export const SIDEBAR_DEFAULT = 380;
export const SIDEBAR_MIN = 320;
export const SIDEBAR_MAX = 520;

export const clampWidth = (w: number): number => Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, Math.round(w)));

const widthKey = (userId: string) => `mywork.sidebarWidth.${userId}`;

export function readWidth(userId: string | undefined): number {
  if (!userId) return SIDEBAR_DEFAULT;
  try {
    const n = Number(window.localStorage.getItem(widthKey(userId)));
    return Number.isFinite(n) && n > 0 ? clampWidth(n) : SIDEBAR_DEFAULT;
  } catch {
    return SIDEBAR_DEFAULT;
  }
}

export function writeWidth(userId: string | undefined, w: number) {
  if (!userId) return;
  try {
    window.localStorage.setItem(widthKey(userId), String(clampWidth(w)));
  } catch {
    // Storage is unavailable: the width just is not remembered.
  }
}

/** "$5,000", "$1,250.50", or "$ —" when the sheet has no amount. */
export const formatAmount = (cents: number | null | undefined): string => {
  if (cents === null || cents === undefined) return '$ —';
  const fraction = cents % 100 !== 0;
  return `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: fraction ? 2 : 0, maximumFractionDigits: fraction ? 2 : 0 })}`;
};

/** Line 1 of a row: "<Client User ID> | <Profile>". Falls back to the KAM title for older rows. */
export const rowTitle = (p: Pick<ProjectHead, 'clientName' | 'profileName' | 'name' | 'orderNumber'>): string => {
  const client = p.clientName?.trim();
  const profile = p.profileName?.trim();
  if (client && profile) return `${client} | ${profile}`;
  return client || profile || p.name || 'Project';
};

/** The standard project name: "<Client User ID> | <Profile> | $<amount>". */
export const rowFullName = (p: Pick<ProjectHead, 'clientName' | 'profileName' | 'name' | 'orderNumber' | 'amountCents'>): string => `${rowTitle(p)} | ${formatAmount(p.amountCents)}`;

/** The avatar: the first letter of the Client User ID only (never the bar). */
export const rowLetter = (p: Pick<ProjectHead, 'clientName' | 'profileName' | 'name' | 'orderNumber'>): string => {
  const src = (p.clientName || p.profileName || p.name || '?').trim();
  const ch = [...src].find((c) => /[\p{L}\p{N}]/u.test(c));
  return (ch ?? '?').toUpperCase();
};
