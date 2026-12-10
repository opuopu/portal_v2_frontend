'use client';

import { createContext, useContext } from 'react';
import type { WorkCounts } from '@/lib/work/v2';

export const UnreadContext = createContext<number>(0);
export { UNREAD_KEY } from '@/lib/notifications/live';

/** How many notifications are unread. Zero outside the provider. */
export const useUnreadCount = () => useContext(UnreadContext);

/** T-327: how many urgent notifications are unread; the Activity badge in the menu shows only this. Zero outside the provider. */
export const UrgentContext = createContext<number>(0);
export const useUrgentCount = () => useContext(UrgentContext);
export { URGENT_KEY } from '@/lib/notifications/live';

/** What the My Work menu item counts: open work for Sales and Operation, else unread notifications. Zero outside the provider. */
export const WorkBadgeContext = createContext<number>(0);
export const useWorkBadge = () => useContext(WorkBadgeContext);

/** The main-menu counts from /work/counts (My Work, Meetings, Issues). Null until loaded or when the person has no My Work. */
export const WorkCountsContext = createContext<WorkCounts | null>(null);
export const useWorkCounts = () => useContext(WorkCountsContext);
