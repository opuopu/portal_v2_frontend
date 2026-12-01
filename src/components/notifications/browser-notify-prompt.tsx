'use client';

/**
 * ADR 0043 retired this My Work prompt: the app-wide push prompt (push-prompt.tsx, shown once after login)
 * asks instead, and the same permission covers browser notifications. Kept so My Work still renders it.
 */
export function BrowserNotifyPrompt() {
  return null;
}
