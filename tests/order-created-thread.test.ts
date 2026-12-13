import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { invalidateOrderCreated } from '../src/lib/realtime/holder-events';

// Live test 4: an order the 5-minute job adds has no mutation of its own, so `order.created` must reload the open
// thread to show the order line and the Portal Bot line.
describe('order.created reloads the open thread', () => {
  const seeded = () => {
    const qc = new QueryClient();
    qc.setQueryData(['work', 'project', 'p1'], { events: [] });
    qc.setQueryData(['work', 'project', 'p2'], { events: [] });
    return qc;
  };
  const stale = (qc: QueryClient, id: string) => qc.getQueryState(['work', 'project', id])?.isInvalidated;

  it('marks only that project thread stale', () => {
    const qc = seeded();
    invalidateOrderCreated(qc, 'p1');
    expect(stale(qc, 'p1')).toBe(true);
    expect(stale(qc, 'p2')).toBe(false);
  });

  it('leaves threads alone without a project id', () => {
    const qc = seeded();
    invalidateOrderCreated(qc, null);
    expect(stale(qc, 'p1')).toBe(false);
  });
});
