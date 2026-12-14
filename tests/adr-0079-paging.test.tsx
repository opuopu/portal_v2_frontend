import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/api', () => ({ api: { request: vi.fn() }, ApiError: class extends Error {} }));
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { Dialog } from '@/components/ui/dialog';
import { joinTicketPages, myTicketListPath, type MyTicketList, type MyTicketRow } from '@/lib/work/ops-thread';

const row = (id: string) => ({ id, projectId: id }) as unknown as MyTicketRow;
const page = (ids: string[], o: Partial<MyTicketList> = {}): MyTicketList =>
  ({ role: 'MEMBER', side: 'OPERATION', filter: 'WAITING_ON_ME', counts: { waitingOnMe: 3, archived: 0 }, teams: [], remindersToday: 0, rows: ids.map(row), ...o }) as MyTicketList;

describe('ADR 0079: My tickets pages', () => {
  it('joins the pages: rows in order, each once, counts from the first, hasMore from the last', () => {
    const j = joinTicketPages([page(['a', 'b'], { total: 3, hasMore: true }), page(['b', 'c'], { hasMore: false })]);
    expect(j?.rows.map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(j?.total).toBe(3);
    expect(j?.hasMore).toBe(false);
    expect(j?.counts.waitingOnMe).toBe(3);
  });

  it('reads an answer in another shape as not loaded', () => {
    expect(joinTicketPages([])).toBeUndefined();
    expect(joinTicketPages([{} as MyTicketList])).toBeUndefined();
  });

  it('asks for page 2 and later, never page=1', () => {
    expect(myTicketListPath('WAITING_ON_ME', null)).not.toContain('page=');
    expect(myTicketListPath('WAITING_ON_ME', null, false, { page: 2 })).toContain('page=2');
  });
});

function EditBox() {
  const [text, setText] = useState('');
  return (
    // An inline onClose is a new function on every render.
    <Dialog title="Edit message" onClose={() => setText('')}>
      <textarea aria-label="Message text" value={text} onChange={(e) => setText(e.target.value)} />
    </Dialog>
  );
}

describe('Dialog focus', () => {
  it('keeps focus in the text box while typing, with an inline onClose', () => {
    render(<EditBox />);
    const box = screen.getByLabelText('Message text') as HTMLTextAreaElement;
    box.focus();
    fireEvent.change(box, { target: { value: 'a' } });
    fireEvent.change(box, { target: { value: 'ab' } });
    expect(document.activeElement).toBe(box);
    expect(box.value).toBe('ab');
  });
});
