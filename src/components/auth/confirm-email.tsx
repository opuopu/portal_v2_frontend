'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ApiError, api as defaultApi, type ApiClient } from '@/lib/api';
import { useLinkToken } from '@/lib/auth/use-link-token';

type State = 'working' | 'done' | 'failed';

/** Opens from the link in the confirmation email and finishes the email change at once. */
export function ConfirmEmail({ client = defaultApi }: { client?: ApiClient }) {
  const token = useLinkToken();
  const started = useRef(false);
  const [result, setState] = useState<State>('working');
  // A link with no token has already failed; nothing needs to run for it.
  const state: State = token === null ? 'failed' : result;
  const [message, setMessage] = useState('This link is incomplete. Open the link from your email again.');

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    client
      .request('/auth/email-change/confirm', { method: 'POST', body: { token }, auth: false })
      .then(() => setState('done'))
      .catch((err) => {
        setMessage(
          err instanceof ApiError && (err.status === 400 || err.status === 409)
            ? err.message
            : 'Could not confirm the email. Check your connection and open the link again.',
        );
        setState('failed');
      });
  }, [token, client]);

  return (
    <section className="space-y-6">
      <h1>Confirm your new email</h1>
      {state === 'working' && <p role="status">Confirming…</p>}
      {state === 'done' && <p role="status">Your email is changed. Use it from now on for password resets.</p>}
      {state === 'failed' && (
        <p role="alert" className="text-late-text">
          {message}
        </p>
      )}
      <Link href="/login" className="inline-block underline underline-offset-4">
        Go to log in
      </Link>
    </section>
  );
}
