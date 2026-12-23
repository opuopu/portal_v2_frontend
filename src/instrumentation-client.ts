import { initBrowserSentry } from '@/lib/sentry';

// ADR 0114: Next.js runs this once in the browser before the app starts.
initBrowserSentry();
