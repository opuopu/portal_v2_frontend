import { afterEach, describe, expect, it, vi } from 'vitest';
import { enablePush } from '../src/lib/push';

// Safari on Mac shows the permission prompt only straight from the click, so it must come before any request.
const setup = (permission: NotificationPermission, answer: NotificationPermission) => {
  const order: string[] = [];
  const requestPermission = vi.fn(async () => {
    order.push('prompt');
    return answer;
  });
  (globalThis as unknown as { Notification: unknown }).Notification = Object.assign(function Notification() {}, { permission, requestPermission });
  (window as unknown as { PushManager: unknown }).PushManager = function PushManager() {};
  const sub = { toJSON: () => ({ endpoint: 'https://web.push.apple.com/x', keys: { p256dh: 'a', auth: 'b' } }) };
  const reg = { pushManager: { getSubscription: async () => null, subscribe: async () => sub } };
  Object.defineProperty(navigator, 'serviceWorker', { value: { register: async () => reg, ready: Promise.resolve(reg) }, configurable: true });
  const request = vi.fn(async (path: string) => {
    order.push(path);
    return path === '/push/public-key' ? { enabled: true, publicKey: 'AQAB' } : {};
  });
  return { order, requestPermission, client: { request } as never };
};

afterEach(() => vi.restoreAllMocks());

describe('enablePush on Safari', () => {
  it('asks permission before any request, then saves the browser', async () => {
    const { order, client } = setup('default', 'granted');
    expect(await enablePush(client)).toBe('on');
    expect(order).toEqual(['prompt', '/push/public-key', '/push/subscriptions']);
  });

  it('a refusal sends nothing to the server', async () => {
    const { order, client } = setup('default', 'denied');
    expect(await enablePush(client)).toBe('denied');
    expect(order).toEqual(['prompt']);
  });

  it('already granted: no prompt again', async () => {
    const { requestPermission, client } = setup('granted', 'granted');
    expect(await enablePush(client)).toBe('on');
    expect(requestPermission).not.toHaveBeenCalled();
  });
});
