// Pages for people who are not logged in. Each page draws its own frame: the sign-in page is two columns, the others are one card.
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-paper">{children}</div>;
}
