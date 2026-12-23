import { beforeEach, describe, expect, it, vi } from 'vitest';

const init = vi.fn();
const setUser = vi.fn();
vi.mock('@sentry/browser', () => ({
  init: (...a: unknown[]) => init(...a),
  setUser: (...a: unknown[]) => setUser(...a),
  globalHandlersIntegration: () => ({}),
  dedupeIntegration: () => ({}),
  linkedErrorsIntegration: () => ({}),
  browserApiErrorsIntegration: () => ({}),
}));

beforeEach(() => {
  vi.resetModules();
  init.mockReset();
  setUser.mockReset();
});

describe('ADR 0114: browser errors to Sentry', () => {
  it('sends nothing without a DSN', async () => {
    const { initBrowserSentry, setSentryUser } = await import('../src/lib/sentry');
    expect(initBrowserSentry('')).toBe(false);
    setSentryUser('u1');
    expect(init).not.toHaveBeenCalled();
    expect(setUser).not.toHaveBeenCalled();
  });

  it('starts once with a DSN and keeps only the id and the path', async () => {
    const { initBrowserSentry, setSentryUser } = await import('../src/lib/sentry');
    expect(initBrowserSentry('https://k@o.ingest.sentry.io/1')).toBe(true);
    expect(initBrowserSentry('https://k@o.ingest.sentry.io/1')).toBe(false);
    expect(init).toHaveBeenCalledTimes(1);
    const opts = init.mock.calls[0][0] as { tracesSampleRate: number; beforeSend: (e: unknown) => unknown };
    expect(opts.tracesSampleRate).toBe(0);
    const event = opts.beforeSend({ request: { url: 'https://portal/x?token=1', headers: { cookie: 'c' } }, user: { id: 'u1', email: 'a@b.c' } });
    expect(event).toEqual({ request: { url: 'https://portal/x' }, user: { id: 'u1' } });
    setSentryUser('u1');
    expect(setUser).toHaveBeenCalledWith({ id: 'u1' });
  });
});
