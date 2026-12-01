'use client';

import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { api, type ApiClient } from '@/lib/api';
import { enablePush, publicKeyOf, pushSupported } from '@/lib/push';

// ADR 0043: after login, one small question per browser. The browser's permission prompt is only ever
// opened by "Turn on" (browsers require a click, and the brief forbids asking on page load).

export const PUSH_ASKED_KEY = 'portal.push.asked';

const asked = (): boolean => {
  try {
    return window.localStorage.getItem(PUSH_ASKED_KEY) === '1';
  } catch {
    return false;
  }
};
const remember = () => {
  try {
    window.localStorage.setItem(PUSH_ASKED_KEY, '1');
  } catch {
    // Not remembering only means asking again next time.
  }
};

export function PushPrompt({ client = api, enable = enablePush }: { client?: ApiClient; enable?: typeof enablePush }) {
  const qc = useQueryClient();
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!pushSupported() || Notification.permission !== 'default' || asked()) return;
    let live = true;
    // Only when the server can push at all.
    void publicKeyOf(client)
      .then((k) => {
        if (live && k.enabled && k.publicKey) setShow(true);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [client]);

  if (!show) return null;
  const close = () => {
    remember();
    setShow(false);
  };
  return (
    <div role="region" aria-label="Push notifications" className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-brand-soft px-5 py-2 text-[13px] text-ink md:px-8">
      <p className="min-w-0 flex-1">Get notified about new updates even when the portal is closed</p>
      <Button
        size="sm"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await enable(client);
          } catch {
            // The browser said no or the service worker failed; Settings can try again.
          } finally {
            setBusy(false);
            close();
            void qc.invalidateQueries({ queryKey: ['account', 'push-state'] });
            void qc.invalidateQueries({ queryKey: ['push', 'devices'] });
          }
        }}
      >
        Turn on
      </Button>
      <Button size="sm" variant="ghost" onClick={close}>
        Later
      </Button>
    </div>
  );
}
