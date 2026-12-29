import { expect, test, type Page } from '@playwright/test';

// Direct Clients › Add client (ADR 0140): the modal at desktop and phone sizes, with a template chosen and with
// "Don't send". Natural demo data only; every API call is answered here.
const API = 'http://api.e2e.test/api/v1';

const ok = (data: unknown, meta?: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, message: 'ok', data, meta }) });

const ME = { id: 'u-admin', name: 'Nadia Rahman', employeeId: '1001', designation: 'Super Admin', teamName: null, departmentName: null };
const DC_ME = {
  roles: ['SUPER_ADMIN'],
  access: { useChats: true, manageClients: true, automation: true },
  nav: { chats: true, clients: true, automation: true, access: true, settings: true, topLevelTab: false },
  unread: 0,
};
const MANAGERS = [{ id: 'm-1', name: 'Opu Hasan' }];
const TEAMS = [{ id: 't-1', name: 'Code Crafters' }];
const SALES = [{ id: 's-1', name: 'Custom Sales Team' }];
const TEMPLATES = [
  { id: 'w-1', name: 'welcome', language: 'en', category: 'UTILITY', body: 'Hi {{name}}, thanks for choosing us for {{project}}. Your project lead is {{lead}}. Reply here any time.', variables: ['name', 'project', 'lead'] },
];

async function mockApi(page: Page, templates = TEMPLATES) {
  await page.route(`${API}/**`, async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    if (path === '/auth/refresh') return route.fulfill(ok({ accessToken: 'e2e-token' }));
    if (path === '/auth/me') return route.fulfill(ok(ME));
    if (path === '/direct-clients/me') return route.fulfill(ok(DC_ME));
    if (path === '/direct-clients/unread') return route.fulfill(ok({ count: 0 }));
    if (path === '/direct-clients/filters') return route.fulfill(ok({ opsManagers: MANAGERS, teams: TEAMS, salesTeams: SALES }));
    if (path === '/direct-clients/options/ops-managers') return route.fulfill(ok(MANAGERS));
    if (path === '/direct-clients/options/teams') return route.fulfill(ok(TEAMS));
    if (path === '/direct-clients/options/sales-teams') return route.fulfill(ok(SALES));
    if (path === '/direct-clients/templates') return route.fulfill(ok(templates));
    if (path === '/direct-clients') return route.fulfill(ok([], { page: 1, limit: 25, total: 0, totalPage: 0, unassignedCount: 0, needsTeam: [] }));
    return route.fulfill(ok([], { page: 1, limit: 25, total: 0, totalPage: 0 }));
  });
}

async function openModal(page: Page) {
  await page.goto('/direct-clients/clients');
  await page.getByRole('button', { name: 'Add client' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add client' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Client name').fill('David Miller');
  await dialog.getByLabel('Project name').fill('Website redesign');
  await dialog.getByLabel('Ops Manager').selectOption('m-1');
  return dialog;
}

/** No sideways scroll anywhere, and no field wider than the dialog. */
async function expectNoOverflow(page: Page) {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(wide).toBe(false);
  const clipped = await page.evaluate(() => {
    const d = document.querySelector('[role="dialog"]')!.getBoundingClientRect();
    return [...document.querySelectorAll('[role="dialog"] input, [role="dialog"] select, [role="dialog"] textarea')].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && (r.left < d.left - 1 || r.right > d.right + 1);
    }).length;
  });
  expect(clipped).toBe(0);
}

const SIZES = [
  { name: '1366', width: 1366, height: 768 },
  { name: '1440', width: 1440, height: 900 },
  { name: '390', width: 390, height: 844 },
];

for (const size of SIZES) {
  test.describe(`Add client at ${size.width}×${size.height}`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test('template chosen', async ({ page }) => {
      await mockApi(page);
      const dialog = await openModal(page);
      await dialog.getByLabel('Lead').fill('Raju');
      const preview = dialog.getByLabel('Message the client will get');
      await expect(preview).toHaveValue('Hi David Miller, thanks for choosing us for Website redesign. Your project lead is Raju. Reply here any time.');
      await expect(preview).toHaveAttribute('readonly', '');
      await expect(dialog.getByLabel('The client agreed to be contacted on WhatsApp.')).toBeVisible();
      // Header and footer stay in view while the body scrolls.
      await expect(dialog.getByRole('heading', { name: 'Add client' })).toBeInViewport();
      await expect(dialog.getByRole('button', { name: 'Add client' })).toBeInViewport();
      await expectNoOverflow(page);
      await expect(dialog).toHaveScreenshot(`add-client-template-${size.name}.png`);
    });

    test("don't send", async ({ page }) => {
      await mockApi(page);
      const dialog = await openModal(page);
      await dialog.getByLabel('Template').selectOption('skip');
      const preview = dialog.getByLabel('Message the client will get');
      await expect(preview).toBeDisabled();
      await expect(preview).toHaveValue('No message will be sent. Use this when the client has already messaged us.');
      await expect(dialog.getByLabel('The client agreed to be contacted on WhatsApp.')).toHaveCount(0);
      await expect(dialog.getByRole('button', { name: 'Add client' })).toBeInViewport();
      await expectNoOverflow(page);
      await expect(dialog).toHaveScreenshot(`add-client-dont-send-${size.name}.png`);
    });
  });
}

test('no approved templates yet', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockApi(page, []);
  const dialog = await openModal(page);
  await expect(dialog.getByText('No approved templates yet — ask Super Admin to press Sync templates in Settings › WhatsApp.')).toBeVisible();
  await expect(dialog.getByLabel('Template')).toHaveValue('skip');
  await expect(dialog.getByLabel('Message the client will get')).toBeDisabled();
});
