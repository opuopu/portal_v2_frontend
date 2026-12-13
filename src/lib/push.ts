'use client';

import type { ApiClient } from '@/lib/api';

// Push notifications on this browser (ADR 0029, T-148): the service worker in public/sw.js shows them.

export type PushState = 'unsupported' | 'off-on-server' | 'denied' | 'on' | 'off';

export const SW_PATH = '/sw.js';

export const pushSupported = (): boolean =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && typeof Notification !== 'undefined';

const keyBytes = (base64url: string): Uint8Array<ArrayBuffer> => {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
};

const currentSubscription = async (): Promise<PushSubscription | null> => {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration('/');
  return (await reg?.pushManager.getSubscription()) ?? null;
};

export const publicKeyOf = (client: ApiClient) => client.request<{ enabled: boolean; publicKey: string | null }>('/push/public-key');

/** Where this browser stands, for the Account page. */
export const pushState = async (client: ApiClient): Promise<PushState> => {
  if (!pushSupported()) return 'unsupported';
  const key = await publicKeyOf(client);
  if (!key.enabled || !key.publicKey) return 'off-on-server';
  if (Notification.permission === 'denied') return 'denied';
  return Notification.permission === 'granted' && (await currentSubscription()) ? 'on' : 'off';
};

/**
 * Asks permission, then saves this browser with the server. The prompt comes first, before any network call: Safari on
 * Mac shows it only straight from the click, and refuses it once the click has waited on a request.
 */
export const enablePush = async (client: ApiClient): Promise<PushState> => {
  if (!pushSupported()) return 'unsupported';
  const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off';
  const key = await publicKeyOf(client);
  if (!key.enabled || !key.publicKey) return 'off-on-server';
  const reg = await navigator.serviceWorker.register(SW_PATH, { scope: '/' });
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key.publicKey) }));
  const json = sub.toJSON();
  await client.request('/push/subscriptions', { method: 'POST', body: { endpoint: json.endpoint, keys: json.keys, expirationTime: json.expirationTime ?? null } });
  return 'on';
};

/** Removes this browser from the server and from the push service. Used by the Account page and by logout. */
export const disablePush = async (client: ApiClient): Promise<void> => {
  const sub = await currentSubscription();
  if (!sub) return;
  try {
    await client.request('/push/subscriptions', { method: 'DELETE', body: { endpoint: sub.endpoint } });
  } finally {
    await sub.unsubscribe().catch(() => false);
  }
};

/** ADR 0043: one saved device, as GET /push/subscriptions lists it (no endpoint or keys). */
export type PushDevice = { id: string; browser: string; createdAt: string; lastUsedAt: string | null; key: string };

export const listDevices = async (client: ApiClient): Promise<PushDevice[]> => {
  const rows = await client.request<PushDevice[]>('/push/subscriptions');
  return Array.isArray(rows) ? rows : [];
};

export const removeDevice = (client: ApiClient, id: string) => client.request(`/push/subscriptions/${id}`, { method: 'DELETE' });

/** The same key the server gives this browser (first 16 hex characters of the endpoint's SHA-256), or null. */
export const currentDeviceKey = async (): Promise<string | null> => {
  try {
    const sub = await currentSubscription();
    if (!sub || typeof crypto === 'undefined' || !crypto.subtle) return null;
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sub.endpoint));
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
  } catch {
    return null;
  }
};
