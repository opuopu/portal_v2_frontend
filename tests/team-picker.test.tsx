import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TeamPicker } from '../src/components/work/my-tickets-list';

// The Manager's team filter on My Work and Projects: a small pill showing the picked team.
afterEach(cleanup);

describe('TeamPicker', () => {
  const teams = [
    { id: 't1', name: 'Code Crafters' },
    { id: 't2', name: 'Tech Squad Solutions' },
  ];

  it('shows All teams, then the picked team, and sends the id (null for All teams)', () => {
    const onChange = vi.fn();
    const { rerender } = render(<TeamPicker teams={teams} value={null} onChange={onChange} />);
    const select = screen.getByRole('combobox', { name: 'Team' }) as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(['All teams', 'Code Crafters', 'Tech Squad Solutions']);
    expect(screen.getByText('All teams', { selector: 'span' })).toBeTruthy();
    fireEvent.change(select, { target: { value: 't2' } });
    expect(onChange).toHaveBeenLastCalledWith('t2');
    rerender(<TeamPicker teams={teams} value="t2" onChange={onChange} />);
    expect(screen.getByText('Tech Squad Solutions', { selector: 'span' })).toBeTruthy();
    fireEvent.change(select, { target: { value: '' } });
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});
