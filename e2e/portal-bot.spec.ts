import { expect, test, type Page } from '@playwright/test';

// Portal Bot (ADR 0078): the open bot with a client update answer, at desktop and phone sizes. Natural demo data only;
// every API call is answered here.
const API = 'http://api.e2e.test/api/v1';

const ok = (data: unknown, meta?: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, message: 'ok', data, meta }) });

const ME = { id: 'u-sales', name: 'Arif Hasan', employeeId: '2001', designation: 'Sales Executive', teamName: null, departmentName: 'Sales' };
const ACCESS = { systemRole: 'USER', menu: [], toolPermissions: [], features: { clientUpdates: true, ai: true } };
const ORDER = {
  id: 'o-1',
  orderId: 'FO83857ED9B08',
  serviceLine: 'Website',
  deliveryDate: null,
  deadlineAt: null,
  status: 'WIP',
  statusLabel: 'In progress',
  isCurrent: true,
  teamId: 't-1',
  teamName: 'uxfusion',
  memberName: 'Md Jusef',
};
const VIEW = {
  project: { id: 'p-1', client: 'David Miller', name: 'Website redesign', profile: 'uxfusion_Fiverr', folderUrl: null },
  viewerSide: 'SALES',
  pendingSide: null,
  orders: [ORDER],
  items: [],
  olderCursor: null,
  closedOld: 0,
  rail: [],
  railOlder: 0,
  waiting: [],
  openTickets: [],
};
const DRAFT =
  'Hi David,\n\nQuick update: the homepage and About page are done, and the blog page is about 60% finished. We will share a preview by [date?].\n\nCould you send your logo as an SVG? That is the last thing we need for the header.\n\nThanks,\nArif';

async function mockApi(page: Page) {
  await page.route(`${API}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/auth/refresh') return route.fulfill(ok({ accessToken: 'e2e-token' }));
    if (path === '/auth/me') return route.fulfill(ok(ME));
    if (path === '/auth/me/access') return route.fulfill(ok(ACCESS));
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
      await page.goto('/my-work?project=p-1');
      await page.getByRole('button', { name: 'Open Portal Bot' }).click();
      const bot = page.getByRole('dialog', { name: 'Portal Bot' });
      await bot.getByRole('button', { name: 'Draft a client update' }).click();
      for (const name of ['Copy', 'Use in reply', 'Make shorter', 'Write again']) await expect(bot.getByRole('button', { name })).toBeVisible();
      await expect(bot.getByText('Daily log · 28 Dec')).toBeVisible();
      await expect(bot.getByText('= not in the project. Fill it in before sending.')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
      await expect(bot).toHaveScreenshot(`portal-bot-client-update-${size.name}.png`);
    });
  });
}
