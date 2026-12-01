'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { ApiError, api as defaultApi, type ApiClient } from '@/lib/api';
import { passwordProblem } from '@/lib/auth/password';
import { useLinkToken } from '@/lib/auth/use-link-token';
import { Field } from './field';

type Props = {
  /** The backend route that takes { token, password }. */
  path: '/invites/accept' | '/auth/password-reset/confirm';
  title: string;
  submitLabel: string;
  doneMessage: string;
  /** Where to send someone whose link is dead. */
  retry: { href: string; label: string };
  client?: ApiClient;
};

/** Set a password from an emailed link. Used for the invite and the reset page. */
export function TokenPasswordForm({ path, title, submitLabel, doneMessage, retry, client = defaultApi }: Props) {
  const token = useLinkToken();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string>();
  const [dead, setDead] = useState(false);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  if (token === undefined) return null;

  const deadLink = (message: string) => (
    <section className="space-y-4">
      <h1>{title}</h1>
      <p role="alert" className="text-late-text">
        {message}
      </p>
      <Link href={retry.href} className="underline underline-offset-4">
        {retry.label}
      </Link>
    </section>
  );

  if (token === null) return deadLink('This link is incomplete. Open the link from your email again.');
  if (dead) return deadLink(error ?? 'This link is invalid or has expired.');

  if (done) {
    return (
      <section className="space-y-6">
        <h1>{title}</h1>
        <p>{doneMessage}</p>
        <Button asChild size="lg" className="w-full">
          <Link href="/login">Go to log in</Link>
        </Button>
      </section>
    );
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const problem = passwordProblem(password) ?? (password !== confirm ? 'The two passwords are not the same.' : null);
    if (problem) {
      setError(problem);
      return;
    }
    setError(undefined);
    setBusy(true);
    try {
      await client.request(path, { method: 'POST', body: { token, password }, auth: false });
      setPassword('');
      setConfirm('');
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 400 && /link/i.test(err.message)) {
        setError(err.message);
        setDead(true);
      } else if (err instanceof ApiError && err.status === 429) {
        setError('Too many attempts. Wait 15 minutes, then try again.');
      } else if (err instanceof ApiError && err.status === 400) {
        setError(err.errorSources[0]?.message ?? err.message);
      } else {
        setError('Could not save the password. Check your connection and try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-8">
      <h1>{title}</h1>
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        <Field
          id="password"
          label="New password"
          type="password"
          size="lg"
          autoComplete="new-password"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Field
          id="confirm"
          label="Type it again"
          type="password"
          size="lg"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          error={error}
        />
        <Button type="submit" size="lg" className="w-full" disabled={busy}>
          {busy ? 'Saving…' : submitLabel}
        </Button>
      </form>
    </section>
  );
}
