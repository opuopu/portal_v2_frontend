import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ usePathname: () => '/my-work' }));

import { Nav } from '../src/components/shell/nav';

afterEach(cleanup);

const labels = () => screen.getAllByRole('link').map((a) => a.textContent);

describe('menu', () => {
  it('shows a Viewer and a Member different menus, hiding items instead of greying them', () => {
    render(<Nav menu={['my-work', 'projects', 'issues', 'team', 'more']} />);
    expect(labels()).toEqual(['Activity', 'My Work', 'Meetings', 'Issues', 'Projects', 'Team', 'More']);
    cleanup();
    render(<Nav menu={['my-work', 'projects', 'issues', 'chat', 'team', 'more']} />);
    expect(labels()).toEqual(['Activity', 'My Work', 'Meetings', 'Issues', 'Projects', 'Chat', 'Team', 'More']);
  });

  it('marks the current page', () => {
    render(<Nav menu={['my-work', 'chat']} />);
    expect(screen.getByRole('link', { name: 'My Work' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Chat' }).getAttribute('aria-current')).toBeNull();
  });

  it('uses one item shape: the current page is a pill with no left border, and collapsed items keep a tooltip', () => {
    render(<Nav menu={['my-work', 'chat']} collapsed />);
    const mine = screen.getByRole('link', { name: 'My Work' });
    expect(mine.className).toContain('bg-side-active');
    expect(mine.className).not.toContain('border-l');
    expect(mine.getAttribute('title')).toBe('My Work');
    expect(screen.getByRole('link', { name: 'Chat' }).className).not.toContain('bg-side-active');
  });

  it('puts a divider between the two groups', () => {
    const { container } = render(<Nav menu={['my-work', 'chat']} />);
    expect(container.querySelectorAll('hr')).toHaveLength(1);
  });
});
