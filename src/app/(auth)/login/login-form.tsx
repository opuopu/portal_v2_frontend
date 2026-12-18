'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api';
import { loginTarget } from '@/lib/notifications/deep-link';
import { useSession } from '@/lib/auth/session';

type Errors = { employeeId?: string; password?: string };

export function LoginForm() {
  const { login } = useSession();
  const router = useRouter();
  const [employeeId, setEmployeeId] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const next: Errors = {};
    if (!employeeId.trim()) next.employeeId = 'Enter your email or employee ID.';
    if (!password) next.password = 'Enter your password.';
    setErrors(next);
    if (next.employeeId || next.password) return;

    setBusy(true);
    try {
      await login(employeeId.trim(), password);
      // ADR 0043: back to the deep link that sent the person here, else Activity if they asked for it, else My Work.
      const next = new URLSearchParams(window.location.search).get('next');
      const openActivity = next
        ? false
        : await api
            .request<{ openActivityOnLogin?: boolean }>('/users/me/settings')
            .then((s) => s.openActivityOnLogin === true)
            .catch(() => false);
      router.replace(loginTarget(next, openActivity));
    } catch (err) {
      // One message for every wrong login, so it never says whether the account exists.
      if (err instanceof ApiError && err.status === 429) {
        setErrors({ password: 'Too many attempts. Wait 15 minutes, then try again.' });
      } else if (err instanceof ApiError && err.status === 401) {
        // An expired temporary password has its own message from the server.
        const expired = /temporary|expired/i.test(err.message);
        setErrors({ password: expired ? err.message : 'Email, employee ID or password is not right. Check both and try again.' });
      } else {
        setErrors({ password: 'Could not log in. Check your connection and try again.' });
      }
      setPassword('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      <div className="space-y-1.5">
        <label htmlFor="employeeId" className="text-sm font-medium">
          Email or Employee ID
        </label>
        <Input placeholder="e.g. EMP-1024"
          id="employeeId"
          size="lg"
          autoComplete="username"
          value={employeeId}
          onChange={(e) => setEmployeeId(e.target.value)}
          aria-invalid={errors.employeeId ? true : undefined}
          aria-describedby={errors.employeeId ? 'employeeId-error' : undefined}
        />
        {errors.employeeId && (
          <p id="employeeId-error" role="alert" className="text-sm text-late-text">
            {errors.employeeId}
          </p>
        )}
      </div>
      <div className="space-y-1.5">
        <label htmlFor="password" className="text-sm font-medium">
          Password
        </label>
        <Input placeholder="Enter your password"
          id="password"
          type={show ? 'text' : 'password'}
          size="lg"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-invalid={errors.password ? true : undefined}
          aria-describedby={errors.password ? 'password-error' : undefined}
        />
        <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-ink-2">
          <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
          Show password
        </label>
        {errors.password && (
          <p id="password-error" role="alert" className="text-sm text-late-text">
            {errors.password}
          </p>
        )}
      </div>
      <Button type="submit" size="lg" className="w-full" disabled={busy}>
        {busy ? 'Logging in…' : 'Log in'}
      </Button>
    </form>
  );
}
