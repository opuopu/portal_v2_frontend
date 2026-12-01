'use client';

import { useSyncExternalStore } from 'react';
import { sanitizeHtml } from '@/lib/update-sheet/sanitize';

/** Shows rich text from the server. It is always cleaned in the browser first; nothing is rendered raw. */
export function SafeHtml({ html, className }: { html: string; className?: string }) {
  // Empty on the server, cleaned in the browser. A string compares by value, so this is a stable snapshot.
  const clean = useSyncExternalStore(
    () => () => {},
    () => sanitizeHtml(html),
    () => '',
  );
  return (
    <div
      data-testid="safe-html"
      className={`space-y-2 text-sm [&_a]:underline [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5 ${className ?? ''}`}
      dangerouslySetInnerHTML={{ __html: clean }}
    />
  );
}
