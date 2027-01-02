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

  it('stays inside the window: a text menu near the right edge opens to the left, near the bottom it opens above', () => {
    const rect = (x: number, y: number, w: number, h: number) => ({ left: x, top: y, right: x + w, bottom: y + h, width: w, height: h, x, y, toJSON: () => ({}) }) as DOMRect;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1000 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      // The list is 300 x 200; the button is 100 x 32 at (880, 740), close to the right and bottom edges.
      return this.getAttribute('role') === 'menu' ? rect(0, 0, 300, 200) : rect(880, 740, 100, 32);
    });
    render(<RowMenu label="Quick reply" text="Quick reply" items={[{ label: 'A long reply that would run past the edge of the screen', onSelect: vi.fn() }]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Quick reply' }));
    const menu = screen.getByRole('menu');
    expect(menu.style.left).toBe('680px'); // its right edge lines up with the button's right edge (980)
    expect(menu.style.top).toBe('736px');
    expect(menu.style.transform).toBe('translateY(-100%)');
    expect(menu.style.visibility).toBe('');
    spy.mockRestore();
  });
});
