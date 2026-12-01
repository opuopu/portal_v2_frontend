import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { emitWorkNotice } from '../src/lib/realtime/work-notice';
import { projectsUpdatedText, useWorkUpdates } from '../src/lib/work/updates';

// "<n> projects updated · Refresh": distinct OTHER projects, never messages.

function Bar({ open }: { open: string | null }) {
  const u = useWorkUpdates(open);
  return (
    <>
      <p>count:{u.count}</p>
      <button type="button" onClick={u.clear}>
        clear
      </button>
    </>
  );
}

afterEach(cleanup);

describe('projects updated bar', () => {
  it('counts 5 messages in one other project as 1 project', () => {
    render(<Bar open={null} />);
    act(() => {
      for (let i = 0; i < 5; i++) emitWorkNotice('p1');
    });
    expect(screen.getByText('count:1')).toBeTruthy();
  });

  it('counts distinct projects: 5 closes in 2 projects is 2', () => {
    render(<Bar open={null} />);
    act(() => {
      ['p1', 'p2', 'p1', 'p2', 'p1'].forEach((p) => emitWorkNotice(p, true, 'changed'));
    });
    expect(screen.getByText('count:2')).toBeTruthy();
  });

  it('does not count messages in the open project, but counts its close or reopen', () => {
    render(<Bar open="p1" />);
    act(() => emitWorkNotice('p1'));
    expect(screen.getByText('count:0')).toBeTruthy();
    act(() => emitWorkNotice('p1', true, 'changed'));
    expect(screen.getByText('count:1')).toBeTruthy();
  });

  it('ignores own actions and reconnects (null project), and clears on Refresh', () => {
    render(<Bar open={null} />);
    act(() => {
      emitWorkNotice('p1', false);
      emitWorkNotice(null, false);
      emitWorkNotice(null);
    });
    expect(screen.getByText('count:0')).toBeTruthy();
    act(() => emitWorkNotice('p3'));
    expect(screen.getByText('count:1')).toBeTruthy();
    act(() => screen.getByText('clear').click());
    expect(screen.getByText('count:0')).toBeTruthy();
  });

  it('switching the open project never inflates the count', () => {
    const { rerender } = render(<Bar open="p1" />);
    act(() => emitWorkNotice('p2'));
    rerender(<Bar open="p2" />);
    act(() => emitWorkNotice('p2'));
    rerender(<Bar open="p1" />);
    act(() => emitWorkNotice('p2'));
    expect(screen.getByText('count:1')).toBeTruthy();
  });

  it('says project or projects', () => {
    expect(projectsUpdatedText(1)).toBe('1 project updated');
    expect(projectsUpdatedText(3)).toBe('3 projects updated');
  });
});
