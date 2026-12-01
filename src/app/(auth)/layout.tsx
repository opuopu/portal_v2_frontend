// Pages for people who are not logged in: login, invite, reset password. One centred card on the app background.
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-surface">
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-12">
        <div className="rounded-xl border border-line bg-paper p-8">{children}</div>
      </main>
    </div>
  );
}
