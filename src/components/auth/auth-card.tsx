import type { ReactNode } from 'react';

/** The frame of the invite, reset and confirm pages: one plain form on a white page. */
export function AuthCard({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-[420px] flex-col justify-center px-6 py-12 [&_h1]:text-[25px] [&_h1]:font-semibold">
      {children}
    </main>
  );
}
