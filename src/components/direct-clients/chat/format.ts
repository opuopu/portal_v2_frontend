import type { WaTemplate } from '@/lib/direct-clients/types';

// Times show in Asia/Dhaka (ADR 0140).
const ZONE = 'Asia/Dhaka';

export const clockOf = (iso: string): string => new Date(iso).toLocaleTimeString('en-GB', { timeZone: ZONE, hour: '2-digit', minute: '2-digit' });

const dayOf = (d: Date): string => d.toLocaleDateString('en-CA', { timeZone: ZONE });

export function dayLabel(iso: string, now = new Date()): string {
  const day = dayOf(new Date(iso));
  if (day === dayOf(now)) return 'Today';
  if (day === dayOf(new Date(now.getTime() - 86_400_000))) return 'Yesterday';
  return new Date(iso).toLocaleDateString('en-GB', { timeZone: ZONE, day: 'numeric', month: 'short', year: 'numeric' });
}

/** "2m", "1h", "3d" for the chat list. */
export function ago(iso: string, now = Date.now()): string {
  const min = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));
  if (min < 1) return 'now';
  if (min < 60) return `${min}m`;
  if (min < 1440) return `${Math.floor(min / 60)}h`;
  return `${Math.floor(min / 1440)}d`;
}

export function windowLeft(closesAt: string, now: number): string {
  const min = Math.max(1, Math.floor((new Date(closesAt).getTime() - now) / 60_000));
  return min < 60 ? `${min} min left` : `${Math.floor(min / 60)} h left`;
}

/** The text the client will get: {{name}} or {{1}} replaced by what was typed; an empty one stays visible. */
export function fillTemplate(t: WaTemplate, values: Record<string, string>): string {
  return t.body.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (whole, key: string) => {
    const name = t.variables.includes(key) ? key : t.variables[Number(key) - 1];
    return (name && values[name]?.trim()) || whole;
  });
}

export const newKey = (): string => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
