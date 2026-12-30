import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Settings › WhatsApp: the test message needs an approved template; without one the button is off and says why.

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request, requestFull: vi.fn() } };
});

import { WhatsappTab } from '../src/components/direct-clients/whatsapp-tab';

const secret = { set: true, last4: 'abcd' };
const settings = (testTemplate: { name: string; language: string } | null) => ({
  webhookUrl: 'https://portal.example/api/v1/whatsapp/webhook',
  accessToken: secret,
  appSecret: secret,
  verifyToken: secret,
  phoneNumberId: '111222',
  wabaId: '333444',
  displayNumber: '+880 1700-000000',
  live: true,
  lastCheck: null,
  secretsKeyMissing: false,
  testTemplate,
});

const show = (testTemplate: { name: string; language: string } | null) => {
  request.mockReset().mockResolvedValue(settings(testTemplate));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <WhatsappTab />
    </QueryClientProvider>,
  );
};

afterEach(cleanup);

describe('Send test message', () => {
  it('is off with a clear next step when no template is approved', async () => {
    show(null);
    expect(await screen.findByText('No approved template yet — approve one in WhatsApp Manager, then Sync templates.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Send test message' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('names the template the test uses, with no notice, when an approved template exists', async () => {
    show({ name: 'welcome_message_v2', language: 'en_US' });
    expect(await screen.findByText('Test uses: welcome_message_v2')).toBeTruthy();
    expect(screen.queryByText(/No approved template yet/)).toBeNull();
  });
});
