'use client';

import { useSession } from '@/lib/auth/session';

const HOUR = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Dhaka' });

/** "Good afternoon, Nadia": by Dhaka time, with the first name. */
export const greetingFor = (name: string | null | undefined, now: Date = new Date()): string => {
  const h = Number(HOUR.format(now));
  const part = h >= 5 && h < 12 ? 'morning' : h >= 12 && h < 17 ? 'afternoon' : 'evening';
  const first = (name ?? '').trim().split(/\s+/)[0];
  return `Good ${part}${first ? `, ${first}` : ''}`;
};

export const useGreeting = () => greetingFor(useSession().user?.name);
