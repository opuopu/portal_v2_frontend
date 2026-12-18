/** The portal mark: Sales and Operation as two circles that share the middle. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg aria-hidden width={36} height={25} viewBox="0 0 38 26" className={className}>
      <circle cx="13" cy="13" r="12" fill="var(--flow-end)" />
      <circle cx="25" cy="13" r="12" fill="var(--logo-sun)" />
      <path d="M19 2.6a12 12 0 0 1 0 20.8 12 12 0 0 1 0-20.8z" fill="var(--card)" />
    </svg>
  );
}
