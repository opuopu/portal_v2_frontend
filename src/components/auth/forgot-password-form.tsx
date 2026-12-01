'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ApiError, api as defaultApi, type ApiClient } from '@/lib/api';
import { Field } from './field';

/** Shown for every valid-looking email, so nobody can find out which accounts exist. */
export const RESET_SENT_MESSAGE = 'If an account uses this email, a reset link has been sent. It works for 15 minutes.';

export function ForgotPasswordForm({ client = defaultApi }: { client?: ApiClient }) {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string>();
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const value = email.trim();
    if (!/^\S+@\S+\.\S+$/.test(value)) {
      setError('Enter the email address you use for the portal.');
      return;
    }
    setError(undefined);
    setBusy(true);
    try {
      await client.request('/auth/password-reset/request', { method: 'POST', body: { email: value }, auth: false });
      setSent(true);
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 429
          ? 'Too many attempts. Wait 15 minutes, then try again.'
          : 'Could not send the request. Check your connection and try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-8">
      <h1>Reset your password</h1>
      {sent ? (
        <p role="status">{RESET_SENT_MESSAGE}</p>
      ) : (
        <form onSubmit={onSubmit} className="space-y-5" noValidate>
          <Field
            id="email"
            label="Email"
            type="email"
            size="lg"
            autoComplete="email"
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={error}
          />
          <Button type="submit" size="lg" className="w-full" disabled={busy}>
            {busy ? 'Sending…' : 'Send reset link'}
          </Button>
        </form>
      )}
      <Link href="/login" className="inline-block underline underline-offset-4">
        Back to log in
      </Link>
    </section>
  );
}
