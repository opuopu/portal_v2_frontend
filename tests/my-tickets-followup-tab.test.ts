import { describe, expect, it } from 'vitest';
import { filterLabel, filterShortLabel, groupHeading, groupRows, TICKET_FILTERS, type MyTicketRow } from '@/lib/work/ops-thread';

describe('My tickets follow-up tab', () => {
  it('names the tab by side', () => {
    expect(TICKET_FILTERS).toEqual(['PROJECTS', 'WAITING_ON_ME', 'WAITING_ON_THEM', 'ARCHIVED']);
    expect(filterLabel('WAITING_ON_THEM', 'OPERATION')).toBe('Waiting on Sales');
    expect(filterLabel('WAITING_ON_THEM', 'SALES')).toBe('Waiting on Ops');
    expect(filterShortLabel('WAITING_ON_THEM', 'SALES')).toBe('On Ops');
    expect(groupHeading('WAITING_ON_THEM', 2, 'SALES')).toBe('WAITING ON OPS · 2');
  });
  it('groups only the rows of the tab', () => {
    const rows = [{ id: 'a', group: 'WAITING_ON_THEM' }, { id: 'b', group: 'WAITING_ON_ME' }] as MyTicketRow[];
    expect(groupRows(rows, 'WAITING_ON_THEM')[0].rows.map((r) => r.id)).toEqual(['a']);
  });
});
