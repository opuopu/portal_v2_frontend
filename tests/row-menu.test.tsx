import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RowMenu } from '../src/components/ui/menu';

// The table row menu is drawn outside the table (a portal), so a scroll box never clips it.
afterEach(cleanup);

describe('RowMenu', () => {
  it('opens outside its scroll box, runs an item and closes; Escape and a scroll close it too', () => {
    const pick = vi.fn();
    render(
      <div data-testid="scroll" style={{ overflow: 'auto' }}>
        <RowMenu label="Actions for Alpha" items={[{ label: 'Move a person to another team', onSelect: pick }, { label: 'Set backup', onSelect: vi.fn() }]} />
      </div>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Alpha' }));
    const menu = screen.getByRole('menu');
    expect(screen.getByTestId('scroll').contains(menu)).toBe(false);
    expect(menu.style.position).toBe('fixed');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move a person to another team' }));
    expect(pick).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Alpha' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Alpha' }));
    fireEvent.scroll(window);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
