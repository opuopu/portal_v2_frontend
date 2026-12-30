import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient } from '../src/lib/api/client';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const ok = (data: unknown) => json(200, { success: true, data });

const fetchWith = (refresh: () => Promise<Response>) =>
  vi.fn(async (url: RequestInfo | URL) => {
    if (String(url).endsWith('/auth/refresh')) return refresh();
    return json(401, { success: false, message: 'You are not logged in' });
  }) as unknown as typeof fetch;

const setup = (refresh: () => Promise<Response>) => {
  const api = createApiClient({ baseUrl: 'http://api.test', fetchImpl: fetchWith(refresh) });
  api.setAccessToken('old');
  const lost = vi.fn();
  api.setSessionLostHandler(lost);
  return { api, lost };
};

describe('refresh during a server restart keeps the session', () => {
  it.each([
    ['a 502', () => Promise.resolve(json(502, {}))],
    ['a 503', () => Promise.resolve(json(503, {}))],
    ['a 429', () => Promise.resolve(json(429, { message: 'Too many requests' }))],
    ['a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('%s on refresh throws a normal error without logging out', async (_name, refresh) => {
    const { api, lost } = setup(refresh);
    const err = await api.request('/things').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).not.toBe(401);
    expect(lost).not.toHaveBeenCalled();
    expect(api.hasAccessToken()).toBe(true);
  });

  it('refresh() still reports false on an outage (page load stays as before)', async () => {
    const { api } = setup(() => Promise.resolve(json(503, {})));
    expect(await api.refresh()).toBe(false);
  });

  it.each([
    ['a 401', () => Promise.resolve(json(401, {}))],
    ['a 403', () => Promise.resolve(json(403, {}))],
    ['no token', () => Promise.resolve(ok({}))],
  ])('%s on refresh still ends the session', async (_name, refresh) => {
    const { api, lost } = setup(refresh);
    await expect(api.request('/things')).rejects.toMatchObject({ status: 401 });
    expect(lost).toHaveBeenCalledTimes(1);
    expect(api.hasAccessToken()).toBe(false);
  });
});
