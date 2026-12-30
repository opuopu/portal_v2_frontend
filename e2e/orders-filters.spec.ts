import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// The Orders page with its Team and Member filters, as an Operations Manager and as a Team Leader, at desktop and phone
// sizes. Natural demo data only; every API call is answered here. SHOTS_DIR says where the pictures go.
const SHOTS = process.env.SHOTS_DIR ?? path.join('e2e', '.results', 'orders-filters');

const ok = (data: unknown, meta?: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, message: 'ok', data, meta }) });

type Who = { me: Record<string, unknown>; access: Record<string, unknown>; choices: { teams: { id: string; name: string }[]; members: { id: string; name: string; teamIds: string[] }[] } };
const MANAGER: Who = {
  me: { id: 'u-mgr', name: 'Opu Sarker', employeeId: '1001', designation: 'Operations Manager', teamName: null, departmentName: 'Operation' },
  access: { systemRole: 'USER', flowRole: 'OPS_MANAGER', menu: ['projects'], toolPermissions: [], features: { clientUpdates: false, ai: false } },
  choices: {
    teams: [
      { id: 't-1', name: 'Code Crafters' },
      { id: 't-2', name: 'Team Astra' },
    ],
    members: [
      { id: 'm-1', name: 'Md Jusef', teamIds: ['t-1'] },
      { id: 'm-2', name: 'Rafi Ahmed', teamIds: ['t-1'] },
      { id: 'm-3', name: 'Sabbir Hossain', teamIds: ['t-2'] },
      { id: 'm-4', name: 'Tania Akter', teamIds: ['t-2'] },
    ],
  },
};
const LEADER: Who = {
  me: { id: 'm-1', name: 'Md Jusef', employeeId: '1002', designation: 'Team Leader', teamName: 'Code Crafters', departmentName: 'Operation' },
  access: { systemRole: 'USER', flowRole: 'OPS_LEADER', menu: [], toolPermissions: [], capabilities: { canUseOpsDesk: true, isTeamLead: true }, features: { clientUpdates: false, ai: false } },
  choices: { teams: [{ id: 't-1', name: 'Code Crafters' }], members: MANAGER.choices.members.filter((m) => m.teamIds.includes('t-1')) },
};

const order = (n: number, client: string, orderNumber: string, team: { id: string; name: string }, assignee: { id: string; name: string } | null, status: string, stepLabel: string, step: string, due: string, overdue = false) => ({
  orderId: `o-${n}`, projectId: `p-${n}`, orderNumber, client, profile: 'uxfusion', service: 'Website', phase: null, serviceLine: { id: 'sl', name: 'Web' }, team, assignee,
  dueAt: due, overdue, step, status, stepLabel, progress: null, openIssue: false, withPerson: assignee, nextStep: assignee ? 'Keep working on it.' : 'Give it to a member.',
});
const CC = { id: 't-1', name: 'Code Crafters' };
const TA = { id: 't-2', name: 'Team Astra' };
const ROWS = [
  order(1, 'ajchristian', 'FO72354389603', CC, { id: 'm-2', name: 'Rafi Ahmed' }, 'inProgress', 'In progress', 'WORK', '2026-12-29T17:59:00.000Z', true),
  order(2, 'readvaughn', 'FO62AF6F787EC6', CC, { id: 'm-1', name: 'Md Jusef' }, 'inQc', 'In QC', 'QC', '2027-01-02T17:59:00.000Z'),
  order(3, 'st4siuu', 'FO7235EA3B203', TA, { id: 'm-3', name: 'Sabbir Hossain' }, 'readyToStart', 'Checklist', 'CHECKLIST', '2027-01-04T17:59:00.000Z'),
  order(4, 'lazoromilian', 'FO21C2C271F86', TA, { id: 'm-4', name: 'Tania Akter' }, 'inProgress', 'In progress', 'WORK', '2027-01-06T17:59:00.000Z'),
  order(5, 'bethwangui891', 'FO4235E3C6506', CC, null, 'needsMember', 'Needs a member', 'MEMBER', '2027-01-08T17:59:00.000Z'),
];

async function mockApi(page: Page, who: Who) {
  await page.clock.setFixedTime(new Date('2026-12-30T20:00:00+06:00'));
  await page.routeWebSocket(/connection\/websocket/, () => {});
  await page.route(/\/api\/v1\//, async (route) => {
    const url = new URL(route.request().url());
    const at = url.pathname.replace(/^.*\/api\/v1/, '');
    if (at === '/auth/refresh') return route.fulfill(ok({ accessToken: 'e2e-token' }));
    if (at === '/auth/me') return route.fulfill(ok(who.me));
    if (at === '/auth/me/access') return route.fulfill(ok(who.access));
    if (at === '/direct-clients/me') return route.fulfill(ok({ roles: [], access: { useChats: false, manageClients: false, automation: false }, nav: { chats: false, clients: false, automation: false, access: false, settings: false, topLevelTab: false }, unread: 0 }));
    if (at === '/flow/order-filters') return route.fulfill(ok(who.choices));
    if (at === '/flow/overview') return route.fulfill(ok({ serviceLines: [] }));
    if (at === '/flow/orders') {
      const teamId = url.searchParams.get('teamId');
      const assigneeId = url.searchParams.get('assigneeId');
      const mine = who === LEADER ? ROWS.filter((r) => r.team.id === 't-1') : ROWS;
      const rows = mine.filter((r) => (!teamId || r.team.id === teamId) && (!assigneeId || r.assignee?.id === assigneeId));
      const n = rows.length;
      return route.fulfill(ok(rows, { page: 1, limit: 30, total: n, totalPage: 1, tabs: { open: n, overdue: rows.filter((r) => r.overdue).length, soon: 1, issues: 0, delivered: 4, all: n + 4 } }));
    }
    if (at === '/notifications/unread-count') return route.fulfill(ok({ count: 0 }));
    return route.fulfill(ok([], { page: 1, limit: 25, total: 0, totalPage: 0 }));
  });
}

for (const size of [
  { name: '1440', width: 1440, height: 900 },
  { name: '390', width: 390, height: 844 },
]) {
  test.describe(`Orders filters at ${size.width}×${size.height}`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, timezoneId: 'Asia/Dhaka', locale: 'en-US' });
    const shot = (name: string) => path.join(SHOTS, `${name}-${size.name}.png`);
    const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);

    test('Operations Manager', async ({ page }) => {
      await mockApi(page, MANAGER);
      await page.goto('/orders');
      const team = page.getByLabel('Team', { exact: true });
      const member = page.getByLabel('Member', { exact: true });
      await expect(page.getByText('ajchristian')).toBeVisible();
      await expect(team.locator('option')).toHaveCount(3);
      await noSideScroll(page);
      await page.screenshot({ path: shot('manager'), animations: 'disabled' });

      await team.selectOption('t-2');
      await expect(page).toHaveURL(/teamId=t-2/);
      await expect(member.locator('option')).toHaveText(['All members', 'Sabbir Hossain', 'Tania Akter']);
      await member.selectOption('m-4');
      await expect(page).toHaveURL(/teamId=t-2&assigneeId=m-4/);
      await expect(page.getByText('lazoromilian')).toBeVisible();
      await expect(page.getByText('ajchristian')).toHaveCount(0);
      await noSideScroll(page);
      await page.screenshot({ path: shot('manager-filtered'), animations: 'disabled' });
    });

    test('Team Leader', async ({ page }) => {
      await mockApi(page, LEADER);
      await page.goto('/orders');
      await expect(page.getByText('ajchristian')).toBeVisible();
      await expect(page.getByLabel('Team', { exact: true })).toHaveCount(0);
      const member = page.getByLabel('Member', { exact: true });
      await expect(member.locator('option')).toHaveText(['All members', 'Md Jusef', 'Rafi Ahmed']);
      await noSideScroll(page);
      await page.screenshot({ path: shot('leader'), animations: 'disabled' });
      await member.selectOption('m-2');
      await expect(page).toHaveURL(/assigneeId=m-2/);
      await expect(page.getByText('readvaughn')).toHaveCount(0);
      await page.screenshot({ path: shot('leader-filtered'), animations: 'disabled' });
    });
  });
}
