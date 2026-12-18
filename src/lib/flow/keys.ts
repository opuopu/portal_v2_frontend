import type { QueryClient } from '@tanstack/react-query';

/** Under ['work'], so every action that already reloads the work lists reloads these too. */
export const FLOW_KEY = ['work', 'flow'] as const;

/** A live event moved an order, a ticket, a holder or a thread: every count, list and open order loads again. */
export const invalidateFlow = (qc: QueryClient): void => void qc.invalidateQueries({ queryKey: FLOW_KEY });
