'use client';

import { useSyncExternalStore } from 'react';

// The link token is read once from the address bar, then the address is cleaned. It is kept here, in
// memory only, so every render of the same page sees the same value after the address has been cleaned.
let kept: string | null | undefined;

const subscribe = () => () => {};

const read = (): string | null => {
  const value = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('token');
  if (value && value.length > 0) {
    kept = value;
    window.history.replaceState(null, '', window.location.pathname);
  } else if (kept === undefined) {
    kept = null;
  }
  return kept ?? null;
};

/**
 * Reads the one-time token from the link (#token=...), then removes it from the address bar so it is
 * not left in history or shared by copy. The token is held in memory only until the form is used.
 * Returns undefined while reading (and on the server), null when the link has no token.
 */
export function useLinkToken(): string | null | undefined {
  return useSyncExternalStore(subscribe, read, () => undefined);
}
