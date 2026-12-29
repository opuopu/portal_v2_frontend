import { expect, test, type Page } from '@playwright/test';
import { AI_UI_ON } from '../src/lib/ai/ai-ui';

// The buttons are hidden until the AI and Zoom keys are set (src/lib/ai/ai-ui.ts).
test.skip(!AI_UI_ON, 'Portal AI buttons are off');

// Portal Bot (ADR 0078): the open bot with a client update answer, at desktop and phone sizes. Natural demo data only;
// every API call is answered here.
const API = 'http://api.e2e.test/api/v1';

const ok = (data: unknown, meta?: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, message: 'ok', data, meta }) });

const ME = { id: 'u-sales', name: 'Arif Hasan', employeeId: '2001', designation: 'Sales Executive', teamName: null, departmentName: 'Sales' };
const ACCESS = { systemRole: 'USER', menu: [], toolPermissions: [], features: { clientUpdates: true, ai: true } };
const ORDER = {
  orderId: 'o-1', projectId: 'p-1', orderNumber: 'FO83857ED9B08', client: 'David Miller', profile: 'uxfusion', service: 'Website', phase: null,
  serviceLine: { id: 'sl', name: 'Web' }, team: { id: 't-1', name: 'uxfusion' }, assignee: { id: 'x', name: 'Md Jusef' }, dueAt: '2027-01-03T17:59:00.000Z', overdue: false,
  step: 'WORK', status: 'inProgress', stepLabel: '60% done', progress: null, openIssue: false, withPerson: { id: 'x', name: 'Md Jusef' }, nextStep: 'Send the delivery.',
  salesPerson: 'Arif Hasan', rail: [{ step: 'WORK', label: 'Work', by: 'Md Jusef', state: 'now' }], yourTurn: false, openIssues: [], startedAt: '2026-12-08T05:00:00.000Z', siblings: [],
  details: { service: 'Website', sheetStatus: 'WIP', instructionUrl: null, orderLink: null, lastSyncedAt: null },
  can: { assignTeam: false, assignMember: false, escalateToManager: false, confirmChecklist: false, editTasks: false, checkQc: false, addFiles: false },
};
const VIEW = {
  project: { id: 'p-1', orderNumber: 'FO83857ED9B08', clientName: 'David Miller', profileName: 'uxfusion', status: 'WIP', dueAt: null, operationTeam: 'uxfusion', salesTeam: null },
  mySide: 'SALES', readOnly: false, issueOpen: false, nextMeeting: null, lastEventId: '1', syncedAt: '2026-12-29T05:00:00.000Z', items: [], events: [],
};
const DRAFT =
  'Hi David,\n\nQuick update: the homepage and About page are done, and the blog page is about 60% finished. We will share a preview by [date?].\n\nCould you send your logo as an SVG? That is the last thing we need for the header.\n\nThanks,\nArif';

async function mockApi(page: Page) {
  await page.route(`${API}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/auth/refresh') return route.fulfill(ok({ accessToken: 'e2e-token' }));
    if (path === '/auth/me') return route.fulfill(ok(ME));
    if (path === '/auth/me/access') return route.fulfill(ok(ACCESS));
    if (path === '/direct-clients/me') return route.fulfill(ok({ roles: [], access: { useChats: false, manageClients: false, automation: false }, nav: { chats: false, clients: false, automation: false, access: false, settings: false, topLevelTab: false }, unread: 0 }));
    if (path === '/ai/status') return route.fulfill(ok({ available: true, reason: null, message: null }));
    if (path === '/ai/runs') return route.fulfill(ok({ resultId: 'r-1', status: 'PENDING', label: 'AI draft' }));
    if (path === '/ai/results/r-1') {
      return route.fulfill(
        ok({
          id: 'r-1',
          feature: 'clientUpdate',
          projectId: 'p-1',
          status: 'OK',
          label: 'AI draft',
          message: null,
          text: DRAFT,
          source: { label: 'Daily log', at: '2026-12-28T09:00:00.000Z' },
        }),
      );
    }
    if (path === '/work/projects/p-1') return route.fulfill(ok(VIEW));
    if (path.startsWith('/flow/projects/p-1')) return route.fulfill(ok(ORDER));
    if (path === '/flow/restricted-words') return route.fulfill(ok({ words: [] }));
    if (path === '/work/quick-phrases') return route.fulfill(ok({ SALES: [], OPERATION: [] }));
    if (path === '/work/projects/p-1/orders') return route.fulfill(ok({ orders: [], totalValueCents: null }));
    if (path === '/work/projects/p-1/work-stage') return route.fulfill(ok({ projectId: 'p-1', workStage: null, openTickets: 0, canQc: false, turn: null }));
    if (path.startsWith('/work/projects/p-1/history')) return route.fulfill(ok({ items: [], events: [], olderCursor: null, newerCursor: null, hasOlder: false, hasNewer: false }));
    if (path === '/notifications/unread-count') return route.fulfill(ok({ count: 0 }));
    return route.fulfill(ok([], { page: 1, limit: 25, total: 0, totalPage: 0 }));
  });
}

for (const size of [
  { name: '1440', width: 1440, height: 900 },
  { name: '390', width: 390, height: 844 },
]) {
  test.describe(`Portal Bot at ${size.width}×${size.height}`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test('client update answer', async ({ page }) => {
      await mockApi(page);
      await page.goto('/messages?project=p-1');
      await page.getByRole('button', { name: 'Open Portal Bot' }).click();
      const bot = page.getByRole('dialog', { name: 'Portal Bot' });
      await bot.getByRole('button', { name: 'Draft a client update' }).click();
      for (const name of ['Copy', 'Use in reply', 'Make shorter', 'Write again']) await expect(bot.getByRole('button', { name })).toBeVisible();
      await expect(bot.getByText('Daily log · 28 Dec')).toBeVisible();
      await expect(bot.getByText('= not in the project. Fill it in before sending.')).toBeVisible();
      // Scroll the chat to the end so the draft's actions and the note are in the picture.
      await bot.locator('.overflow-y-auto').first().evaluate((el) => el.scrollTo(0, el.scrollHeight));
      expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
      await expect(bot).toHaveScreenshot(`portal-bot-client-update-${size.name}.png`);
    });
  });
}
