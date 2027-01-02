import { describe, expect, it } from 'vitest';
import { buildTimeline, fullLogText, NO_SHEET_LINE, type ProjectView, type WorkEvent } from '@/lib/work/v2';

// ADR 0158: an order the KAM sheet gives no Instruction Sheet yet shows one Portal Bot notice; its link line replaces it.
const event = (id: string, meta: Record<string, unknown>, orderId: string | null = null): WorkEvent =>
  ({ id, type: 'INSTRUCTION_SHEET', at: `2027-01-02T08:0${id}:00.000Z`, actor: null, itemId: null, orderId, meta }) as unknown as WorkEvent;
const timeline = (events: WorkEvent[]) => buildTimeline({ items: [], events } as unknown as ProjectView);
const notes = (rows: ReturnType<typeof buildTimeline>) => rows.filter((r) => r.kind === 'note' && r.text === NO_SHEET_LINE);

describe('no Instruction Sheet line', () => {
  it('shows the notice while the order has no link', () => {
    expect(notes(timeline([event('1', { url: null, missing: true }, 'o1')]))).toHaveLength(1);
    expect(fullLogText(event('1', { url: null }), undefined)).toBe(`Portal Bot · ${NO_SHEET_LINE}`);
  });

  it('a later link for the same order replaces it; another order keeps its own notice', () => {
    const rows = timeline([event('1', { url: null, missing: true }, 'o1'), event('2', { url: null, missing: true }, 'o2'), event('3', { url: 'https://docs.example/s' }, 'o1')]);
    expect(notes(rows)).toHaveLength(1);
    expect(rows.filter((r) => r.kind === 'bot')).toHaveLength(1);
  });
});
