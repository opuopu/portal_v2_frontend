import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient } from '../src/lib/api/client';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const ok = (data: unknown) => json(200, { success: true, data });

// A fetch fake that answers by URL, in order, and records every call.
const fakeFetch = (routes: Record<string, Response[]>) => {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fn = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const path = String(url).replace('http://api.test', '');
    calls.push({ url: path, headers: (init?.headers ?? {}) as Record<string, string> });
    const next = routes[path]?.shift();
    if (!next) throw new Error(`unexpected call to ${path}`);
    return next;
  });
  return { fn: fn as unknown as typeof fetch, calls };
};

describe('api client', () => {
  it('sends the access token as a Bearer header', async () => {
    const { fn, calls } = fakeFetch({ '/things': [ok([1])] });
    const api = createApiClient({ baseUrl: 'http://api.test', fetchImpl: fn });
    api.setAccessToken('tok-1');
    expect(await api.request('/things')).toEqual([1]);
    expect(calls[0].headers.Authorization).toBe('Bearer tok-1');
  });

  it('refreshes once on 401, then retries the call with the new token', async () => {
    const { fn, calls } = fakeFetch({
      '/things': [json(401, { success: false, message: 'You are not logged in' }), ok(['fresh'])],
      '/auth/refresh': [ok({ accessToken: 'tok-2' })],
    });
    const api = createApiClient({ baseUrl: 'http://api.test', fetchImpl: fn });
    api.setAccessToken('old');
    const lost = vi.fn();
    api.setSessionLostHandler(lost);

    expect(await api.request('/things')).toEqual(['fresh']);
    expect(calls.map((c) => c.url)).toEqual(['/things', '/auth/refresh', '/things']);
    expect(calls[2].headers.Authorization).toBe('Bearer tok-2');
    expect(lost).not.toHaveBeenCalled();
  });

  it('shares one refresh between calls that fail together', async () => {
    const { fn, calls } = fakeFetch({
      '/a': [json(401, {}), ok('a')],
      '/b': [json(401, {}), ok('b')],
      '/auth/refresh': [ok({ accessToken: 'tok-2' })],
    });
    const api = createApiClient({ baseUrl: 'http://api.test', fetchImpl: fn });
    const [a, b] = await Promise.all([api.request('/a'), api.request('/b')]);
    expect([a, b]).toEqual(['a', 'b']);
    expect(calls.filter((c) => c.url === '/auth/refresh')).toHaveLength(1);
  });

  it('sends the person to login when the refresh fails', async () => {
    const { fn, calls } = fakeFetch({
      '/things': [json(401, { success: false, message: 'You are not logged in' })],
      '/auth/refresh': [json(401, { success: false, message: 'You are not logged in' })],
    });
    const api = createApiClient({ baseUrl: 'http://api.test', fetchImpl: fn });
    api.setAccessToken('old');
    const lost = vi.fn();
    api.setSessionLostHandler(lost);

    await expect(api.request('/things')).rejects.toMatchObject({ status: 401 });
    expect(lost).toHaveBeenCalledTimes(1);
    expect(api.hasAccessToken()).toBe(false);
    expect(calls.filter((c) => c.url === '/auth/refresh')).toHaveLength(1);
  });

  it('does not loop: a 401 after a good refresh ends the session instead of refreshing again', async () => {
    const { fn, calls } = fakeFetch({
      '/things': [json(401, {}), json(401, {})],
      '/auth/refresh': [ok({ accessToken: 'tok-2' })],
    });
    const api = createApiClient({ baseUrl: 'http://api.test', fetchImpl: fn });
    const lost = vi.fn();
    api.setSessionLostHandler(lost);
    await expect(api.request('/things')).rejects.toBeInstanceOf(ApiError);
    expect(calls.map((c) => c.url)).toEqual(['/things', '/auth/refresh', '/things']);
    expect(lost).toHaveBeenCalledTimes(1);
  });

  it('a wrong login (auth: false) is an error, not a refresh or a redirect', async () => {
    const { fn, calls } = fakeFetch({ '/auth/login': [json(401, { success: false, message: 'Invalid login' })] });
    const api = createApiClient({ baseUrl: 'http://api.test', fetchImpl: fn });
    const lost = vi.fn();
    api.setSessionLostHandler(lost);
    await expect(api.request('/auth/login', { method: 'POST', body: {}, auth: false })).rejects.toMatchObject({ status: 401 });
    expect(calls).toHaveLength(1);
    expect(lost).not.toHaveBeenCalled();
  });
});
