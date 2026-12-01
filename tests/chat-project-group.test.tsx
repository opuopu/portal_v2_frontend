import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), useParams: () => ({}), usePathname: () => '/chat' }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Me' } }) }));
vi.mock('../src/lib/api', () => ({ api: { request: vi.fn(), requestFull: vi.fn() } }));

import { ConversationList } from '../src/components/chat/conversation-list';
import { formatAmount, ProjectGroupDialog } from '../src/components/chat/project-group-dialog';
import { api } from '../src/lib/api';
import { createEventBus, RealtimeContext } from '../src/lib/realtime/chat-events';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const requestFull = api.requestFull as unknown as ReturnType<typeof vi.fn>;

let createAnswer: () => unknown;

beforeEach(() => {
  push.mockReset();
  createAnswer = () => ({ conversationId: 'conv1', created: true, name: 'client-a | Profile One | $1200' });
  request.mockReset().mockImplementation(async (path: string) => {
    if (path.startsWith('/projects/find')) {
      const q = new URLSearchParams(path.split('?')[1]);
      if (!q.get('client')) return { step: 'client', options: [{ value: 'client-a', count: 2 }, { value: 'client-b', count: 1 }] };
      return { step: 'profile', options: [{ value: 'Profile One', count: 2 }, { value: 'Profile Two', count: 1 }] };
    }
    if (path === '/projects/client-group') {
      const r = createAnswer();
      if (r instanceof Error) throw r;
      return r;
    }
    return {};
  });
});
afterEach(cleanup);

const show = (onClose = vi.fn()) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ProjectGroupDialog onClose={onClose} />
    </QueryClientProvider>,
  );

const toAmount = async () => {
  fireEvent.click(await screen.findByRole('button', { name: /client-a/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Profile One/ }));
  return screen.findByLabelText('Amount');
};

describe('formatting the amount', () => {
  it('matches what the server writes', () => {
    expect(formatAmount('1200')).toBe('1200');
    expect(formatAmount('0050.5')).toBe('50.50');
    expect(formatAmount('75.00')).toBe('75');
  });
});

describe('New group: client, profile, typed amount', () => {
  it('lists the clients, then that client’s profiles, asking the server for each', async () => {
    show();
    const clients = await screen.findByRole('list', { name: 'Clients' });
    expect(within(clients).getAllByRole('listitem')).toHaveLength(2);
    fireEvent.click(within(clients).getByRole('button', { name: /client-a/ }));
    const profiles = await screen.findByRole('list', { name: 'Profiles' });
    expect(within(profiles).getAllByRole('listitem')).toHaveLength(2);
    expect(request).toHaveBeenCalledWith('/projects/find?');
    expect(request).toHaveBeenCalledWith('/projects/find?client=client-a');
  });

  it('shows the group name as the amount is typed, and creates it and opens it', async () => {
    const onClose = vi.fn();
    show(onClose);
    const amount = await toAmount();
    const create = screen.getByRole('button', { name: 'Create group' }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    expect(screen.getByText(/client-a \| Profile One \| \$…/)).toBeTruthy();
    fireEvent.change(amount, { target: { value: '01200.0' } });
    expect(screen.getByText('client-a | Profile One | $1200')).toBeTruthy();
    expect(create.disabled).toBe(false);
    fireEvent.click(create);
    await waitFor(() => expect(push).toHaveBeenCalledWith('/chat/conv1'));
    expect(request).toHaveBeenCalledWith('/projects/client-group', { method: 'POST', body: { client: 'client-a', profile: 'Profile One', amount: '01200.0' } });
    expect(onClose).toHaveBeenCalled();
  });

  it('fills the profile in from KAM when the client has only one, and goes straight to the amount', async () => {
    request.mockImplementation(async (path: string) => {
      const q = new URLSearchParams(path.split('?')[1]);
      return q.get('client') ? { step: 'profile', options: [{ value: 'Profile One', count: 1 }] } : { step: 'client', options: [{ value: 'client-a', count: 1 }] };
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: /client-a/ }));
    fireEvent.change(await screen.findByLabelText('Amount'), { target: { value: '300' } });
    expect(screen.getByText('client-a | Profile One | $300')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Profiles' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('list', { name: 'Clients' })).toBeTruthy();
  });

  it('does not accept an amount that is not a number above zero', async () => {
    show();
    const amount = await toAmount();
    for (const bad of ['abc', '0', '-5', '12.345', '1,200']) {
      fireEvent.change(amount, { target: { value: bad } });
      expect(screen.getByRole('alert').textContent).toContain('number');
      expect((screen.getByRole('button', { name: 'Create group' }) as HTMLButtonElement).disabled).toBe(true);
    }
    expect(request.mock.calls.some((c) => c[0] === '/projects/client-group')).toBe(false);
  });

  it('shows the server’s reason when the group cannot be created, and stays open', async () => {
    createAnswer = () => new Error('This client and profile are not in the KAM sheet. Add the order to the sheet first.');
    show();
    fireEvent.change(await toAmount(), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create group' }));
    expect(await screen.findByText(/not in the KAM sheet/)).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });

  it('goes back a step, and searches the clients as you type', async () => {
    show();
    await toAmount();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('list', { name: 'Profiles' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('list', { name: 'Clients' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Search clients'), { target: { value: 'client-b' } });
    await waitFor(() => expect(request).toHaveBeenCalledWith('/projects/find?q=client-b'));
  });

  it('says to add the order to the KAM sheet when the client is not found', async () => {
    request.mockImplementation(async () => ({ step: 'client', options: [] }));
    show();
    expect(await screen.findByText(/add the order there first/)).toBeTruthy();
  });
});

describe('the entry in the chat list', () => {
  it('New group in the list header opens it', async () => {
    requestFull.mockReset().mockResolvedValue({ data: [], meta: null });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RealtimeContext.Provider value={{ bus: createEventBus(), connection: 'connected', chatUnread: 0 }}>
          <ConversationList />
        </RealtimeContext.Provider>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'New group' }));
    expect(await screen.findByRole('dialog', { name: 'New group' })).toBeTruthy();
  });
});
