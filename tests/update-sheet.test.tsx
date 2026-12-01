import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it } from 'vitest';
import { SafeHtml } from '../src/components/update-sheet/safe-html';
import { EntryActions } from '../src/components/update-sheet/entry-actions';
import type { Entry } from '../src/lib/update-sheet/types';

afterEach(cleanup);

const entry: Entry = {
  id: '1', clientName: 'Acme', orderNumber: '42', message: '<p>Hi</p>', attachments: null, opsComment: null,
  salesComment: null, updateTo: 'ORDER_PAGE_UPDATE', reference: null, profile: { id: 'p', name: 'Prof' },
  createdBy: null, editedAt: null, tlCheckedBy: null, tlCheckedAt: null, doneBy: null, sentAt: null,
  createdAt: '2026-11-26T00:00:00Z',
};

const wrap = (ui: React.ReactElement) => (
  <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>
);

describe('update sheet message', () => {
  it('does not render a script tag or inline handlers', async () => {
    const dirty = '<p>Hello</p><script>window.__pwned = 1</script><img src=x onerror="window.__pwned=1"><a href="javascript:alert(1)">x</a>';
    const { container } = render(<SafeHtml html={dirty} />);
    await waitFor(() => expect(screen.getByText('Hello')).toBeTruthy());
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.innerHTML).not.toContain('onerror');
    expect(container.innerHTML).not.toContain('javascript:');
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
  });
});

describe('entry buttons', () => {
  it('hides TL check and Done without the permission', () => {
    render(wrap(<EntryActions entry={entry} access={{ systemRole: 'USER', toolPermissions: [] }} />));
    expect(screen.queryByRole('button', { name: /TL check/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
  });

  it('shows TL check and Done with the permission', () => {
    render(
      wrap(<EntryActions entry={entry} access={{ systemRole: 'USER', toolPermissions: ['UPDATE_SHEET_TL_CHECK', 'UPDATE_SHEET_DONE'] }} />),
    );
    expect(screen.getByRole('button', { name: 'TL check' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
  });
});
