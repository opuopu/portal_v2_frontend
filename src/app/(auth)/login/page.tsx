import Link from 'next/link';
import { LoginForm } from './login-form';

export default function LoginPage() {
  return (
    <section className="space-y-8">
      <h1>Log in</h1>
      <LoginForm />
      <Link href="/forgot-password" className="inline-block text-sm text-brand underline-offset-4 hover:underline">
        Forgot your password?
      </Link>
    </section>
  );
}
