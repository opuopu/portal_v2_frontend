import * as Sentry from '@sentry/browser';

/**
 * ADR 0114: errors in the browser go to Sentry when NEXT_PUBLIC_SENTRY_DSN was set at build time; without it nothing is
 * sent. No personal data: no names, emails, cookies, form values or query strings; only the page path and the user's id.
 */
let enabled = false;

export function initBrowserSentry(dsn = process.env.NEXT_PUBLIC_SENTRY_DSN) {
  if (!dsn?.trim() || enabled || typeof window === 'undefined') return false;
  Sentry.init({
    dsn: dsn.trim(),
    environment: process.env.NODE_ENV,
    tracesSampleRate: 0,
    // Only the SDK's error handlers: no replays, no performance tracing.
    defaultIntegrations: false,
    integrations: [Sentry.globalHandlersIntegration(), Sentry.dedupeIntegration(), Sentry.linkedErrorsIntegration(), Sentry.browserApiErrorsIntegration()],
    beforeSend(event) {
      if (event.request?.url) event.request = { url: event.request.url.split('?')[0] };
      if (event.user) event.user = event.user.id ? { id: event.user.id } : undefined;
      return event;
    },
  });
  enabled = true;
  return true;
}

/** Ties later errors to the signed-in person by id only; null on logout. */
export function setSentryUser(id: string | null) {
  if (enabled) Sentry.setUser(id ? { id } : null);
}
