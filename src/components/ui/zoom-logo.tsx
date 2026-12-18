import { cn } from '@/lib/utils';

/** The Zoom mark, shown on every meeting: a rounded square in Zoom blue with a white video camera. The colour is the --zoom token. */
export function ZoomLogo({ className }: { className?: string }) {
  return (
    <svg role="img" aria-label="Zoom" viewBox="0 0 32 32" className={cn('h-8 w-8 shrink-0', className)}>
      <rect width="32" height="32" rx="8" className="fill-zoom" />
      <g className="fill-paper">
        <rect x="6" y="10.5" width="13" height="11" rx="2.5" />
        <path d="M21 14.2 26 11v10l-5-3.2z" />
      </g>
    </svg>
  );
}
