'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { AuthCard } from '@/components/auth/auth-card';
import { Field } from '@/components/auth/field';
import { ApiError } from '@/lib/api';
import { passwordProblem } from '@/lib/auth/password';
import { useSession } from '@/lib/auth/session';

/** Shown instead of the whole app while the person is on a temporary password. */
export function SetPasswordScreen() {
  const { setFirstPassword, logout } = useSession();
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const problem = passwordProblem(next) ?? (next !== confirm ? 'The two passwords are not the same.' : null);
    setError(problem ?? '');
    if (problem) return;
    setBusy(true);
    try {
      await setFirstPassword(next);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the password. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard>
      <div className="space-y-5">
      <h1>Set your new password</h1>
      <p className="text-ink-2">You are using a temporary password. Choose your own password to continue.</p>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <Field id="new-password" label="New password" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
        <Field id="confirm-password" label="Confirm new password" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={error} />
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? 'Saving…' : 'Set password'}
        </Button>
      </form>
      <button type="button" className="text-sm text-link underline-offset-4 hover:underline" onClick={() => void logout()}>
        Log out
      </button>
      </div>
    </AuthCard>
  );
}
