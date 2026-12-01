'use client';

import { createContext, useContext } from 'react';

export const UnreadContext = createContext<number>(0);
export { UNREAD_KEY } from '@/lib/notifications/live';

/** How many notifications are unread. Zero outside the provider. */
export const useUnreadCount = () => useContext(UnreadContext);

/** What the My Work menu item counts: open work for Sales and Operation, else unread notifications. Zero outside the provider. */
export const WorkBadgeContext = createContext<number>(0);
export const useWorkBadge = () => useContext(WorkBadgeContext);

/** The main-menu counts from /work/counts (My Work, Meetings, Issues). Null until loaded or when the person has no My Work. */
export const WorkCountsContext = createContext<{ myWork: number; meetings: number; issues: number } | null>(null);
export const useWorkCounts = () => useContext(WorkCountsContext);
