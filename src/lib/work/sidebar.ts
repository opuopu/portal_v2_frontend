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

/**
 * T-272, v4 UI wording §1.4: the value in a title is the current order's. Null (no last part) when that order has
 * no value yet; a project with no current order keeps the project amount.
 */
export const rowAmount = (p: Pick<ProjectHead, 'amountCents' | 'orderValueCents'>): string | null => {
  if (p.orderValueCents === undefined) return formatAmount(p.amountCents);
  return p.orderValueCents === null ? null : formatAmount(p.orderValueCents);
};

/** The standard project name: "<Client User ID> | <Profile> | $<value>". */
export const rowFullName = (p: Pick<ProjectHead, 'clientName' | 'profileName' | 'name' | 'orderNumber' | 'amountCents' | 'orderValueCents'>): string => {
  const amount = rowAmount(p);
  return amount ? `${rowTitle(p)} | ${amount}` : rowTitle(p);
};

/** The avatar: the first letter of the Client User ID only (never the bar). */
export const rowLetter = (p: Pick<ProjectHead, 'clientName' | 'profileName' | 'name' | 'orderNumber'>): string => {
  const src = (p.clientName || p.profileName || p.name || '?').trim();
  const ch = [...src].find((c) => /[\p{L}\p{N}]/u.test(c));
  return (ch ?? '?').toUpperCase();
};
