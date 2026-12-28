import Link from 'next/link';
import { LoginForm } from '@/app/(auth)/login/login-form';

const STEPS = ['Received', 'Team', 'Member', 'Checklist', 'Work', 'QC', 'Send', 'Delivered'];

/** The sign-in page: the story of an order on the left, the form on the right. On a phone the story sits above the form. */
export function LoginScreen() {
  return (
    <div className="grid min-h-screen bg-paper md:grid-cols-[1.15fr_1fr]">
      <section aria-label="About the portal" className="flex flex-col justify-between gap-8 bg-side px-6 py-8 text-side-active md:gap-10 md:px-[clamp(28px,5vw,76px)] md:py-11">
        <p className="flex items-center gap-2.5 text-[17px] font-semibold">
          <span aria-hidden className="relative inline-block h-[30px] w-[30px]">
            <span className="absolute top-0 left-0 h-5 w-5 rounded-full bg-[var(--flow-end)]" />
            <span className="absolute right-0 bottom-0 h-3.5 w-3.5 rounded-full bg-amber" />
          </span>
          STA PORTAL
        </p>
        <div>
          <h1 className="mb-6 text-[28px] leading-[1.12] font-semibold text-side-active md:mb-11 md:text-[clamp(32px,4vw,52px)]">Every order, in the right hands.</h1>
          <ol aria-label="The eight steps of an order" className="flex flex-wrap gap-x-5 gap-y-3 md:flex-nowrap md:gap-x-0">
            {STEPS.map((s, i) => (
              <li key={s} className="flex items-center gap-2 text-[13px] text-side-text md:min-w-0 md:flex-1 md:flex-col md:gap-1.5 md:text-center">
                <span aria-hidden className="grid h-[26px] w-[26px] place-items-center rounded-full border-2 border-side-line text-[11.5px] font-semibold">
                  {i + 1}
                </span>
                {s}
              </li>
            ))}
          </ol>
        </div>
        <p className="max-md:hidden text-[13px] text-side-muted">One list of orders, from the sheet to the client.</p>
      </section>
      <main className="flex items-center justify-center px-6 py-10">
        <div className="w-full max-w-[390px]">
          <h2 className="mb-1 text-[25px] font-semibold">Log in</h2>
          <p className="mb-6 text-ink-2">Use your email or employee ID.</p>
          <LoginForm />
          <Link href="/forgot-password" className="mt-5 inline-block text-sm text-link underline-offset-4 hover:underline">
            Forgot your password?
          </Link>
        </div>
      </main>
    </div>
  );
}
