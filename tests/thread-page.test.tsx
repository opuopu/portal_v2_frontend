import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

// A project opened from a My dashboard tab opens on its own thread page; Back returns to that tab.

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: nav.push, replace: vi.fn() }), usePathname: () => '/ops-desk' }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/api', () => ({ api: { request: vi.fn() } }));
const pane = vi.hoisted(() => ({ props: null as null | { projectId: string; focusId: string | null; onBack: () => void } }));
vi.mock('../src/components/work/work-project', () => ({
  projectKey: (id: string) => ['work', 'project', id],
  ProjectPane: (p: { projectId: string; focusId: string | null; onBack: () => void }) => {
    pane.props = p;
    return <div data-testid="pane">{p.projectId}</div>;
  },
}));

import { backLabel, safeFrom, threadHref } from '../src/lib/work/thread-link';
import { deskRowHref } from '../src/lib/work/sales-desk';
import { ThreadScreen } from '../src/components/work/thread-screen';

afterEach(cleanup);

describe('thread links', () => {
  it('builds the thread page link with the item and where Back goes', () => {
    expect(threadHref('p1')).toBe('/thread/p1');
    expect(threadHref('p1', { item: 'i9', from: '/ops-desk?tab=qc' })).toBe('/thread/p1?item=i9&from=%2Fops-desk%3Ftab%3Dqc');
    expect(deskRowHref('p1', 'i2')).toBe('/thread/p1?item=i2&from=%2Fdashboard');
  });

  it('only ever goes back inside the portal', () => {
    for (const bad of [null, '', 'https://evil.test', '//evil.test', '/\\evil.test', '/thread/p2', 'javascript:alert(1)']) expect(safeFrom(bad)).toBe('/dashboard');
    expect(safeFrom('/ops-desk?tab=qc')).toBe('/ops-desk?tab=qc');
  });

  it('words Back for where it goes', () => {
    expect(backLabel('/ops-desk?tab=qc')).toBe('Back to My dashboard');
    expect(backLabel('/dashboard')).toBe('Back to My dashboard');
    expect(backLabel('/projects?status=open')).toBe('Back to Projects');
  });
});

describe('thread page', () => {
  it('shows the project and a Back link to the tab it came from', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ThreadScreen projectId="p1" item="i9" from="/ops-desk?tab=qc" />
      </QueryClientProvider>,
    );
    expect(screen.getByTestId('pane').textContent).toBe('p1');
    expect(pane.props?.focusId).toBe('i9');
    expect(screen.getByRole('link', { name: 'Back to My dashboard' }).getAttribute('href')).toBe('/ops-desk?tab=qc');
    pane.props?.onBack();
    expect(nav.push).toHaveBeenCalledWith('/ops-desk?tab=qc');
  });

  it('falls back to My dashboard for an unsafe Back target', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ThreadScreen projectId="p1" item={null} from="https://evil.test" />
      </QueryClientProvider>,
    );
    expect(screen.getByRole('link', { name: 'Back to My dashboard' }).getAttribute('href')).toBe('/dashboard');
  });
});
