import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';

// Messages with "Show unread only" off and on, and the "Give to teams" dialog, at desktop and phone sizes. Natural demo
// data only; every API call is answered here. SHOTS_DIR says where the pictures go.
const SHOTS = process.env.SHOTS_DIR ?? path.join('e2e', '.results', 'unread-teams');

const ok = (data: unknown, meta?: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, message: 'ok', data, meta }) });

const ME = { id: 'u-ops', name: 'Opu Sarker', employeeId: '1001', designation: 'Operations Manager', teamName: null, departmentName: 'Operation' };
const ACCESS = { systemRole: 'USER', flowRole: 'OPS_MANAGER', menu: ['projects'], toolPermissions: [], features: { clientUpdates: false, ai: false } };

const row = (n: number, clientName: string, orderNumber: string, team: string, time: string, byName: string, side: string, text: string, unread = 0) => ({
  projectId: `p-${n}`, clientName, name: clientName, orderNumber, team, unread,
  last: { at: `2026-12-30T${time}:00+06:00`, byName, side, text, mine: false },
});
const ROWS = [
  row(2, 'readvaughn', 'FO62AF6F787EC6', 'Team SMM & Graphics', '19:10', 'A K M Fahim Faysal', 'SALES', 'please check'),
  row(3, 'winder_urania', 'FO41C4B71DB84_meta', 'Team Meta Ads', '18:12', 'Tanvir Hossain Abir', 'OPERATION', 'attached'),
  row(4, 'st4siuu', 'FO7235EA3B203', 'Team Meta Ads', '17:45', 'Mohammad Masud Rana', 'OPERATION', 'please share the access', 1),
  row(5, 'lazoromilian', 'FO21C2C271F86', 'Team Meta Ads', '17:40', 'Prottasha Pijush Madhu', 'SALES', 'ok', 1),
  row(6, 'bethwangui891', 'FO4235E3C6506', 'Team Meta Ads', '17:21', 'Mohammad Safiul Alam', 'OPERATION', 'sent'),
  row(1, 'ajchristian', 'FO72354389603', 'Team Google Ads', '17:09', 'Md. Keramot Ali', 'SALES', 'Message', 3),
];

const team = (id: string, name: string, leader: string, selected = false) => ({ id, name, leader, selected });
const TEAMS = [
  team('t-1', 'Code Crafters', 'Md Jusef', true),
  team('t-2', 'Tech Squad Solutions', 'Rahim'),
  team('t-3', 'Team Astra', 'Sabbir', true),
  team('t-4', 'Binary Bards', 'Tanim'),
  team('t-5', 'Neural Nexus', 'Rafi'),
  team('t-6', 'Game Rangers', 'Shuvo'),
];

const ORDER = {
  orderId: 'o-1', projectId: 'p-1', orderNumber: 'FO72354389603', client: 'ajchristian', profile: 'uxfusion', service: 'Website', phase: null,
  serviceLine: { id: 'sl', name: 'Web' }, team: { id: 't-1', name: 'Code Crafters' }, assignee: null, dueAt: '2027-01-03T17:59:00.000Z', overdue: false,
  step: 'MEMBER', status: 'needsMember', stepLabel: 'Needs a member', progress: null, openIssue: false, withPerson: { id: 'x', name: 'Md Jusef' }, nextStep: 'Give it to a member.',
  salesPerson: 'Arif Hasan', rail: [{ step: 'MEMBER', label: 'Member', by: 'Md Jusef', state: 'now' }], yourTurn: false, openIssues: [], startedAt: '2026-12-28T05:00:00.000Z', siblings: [],
  details: { service: 'Website', sheetStatus: 'WIP', instructionUrl: null, orderLink: null, lastSyncedAt: null },
  can: { assignTeam: true, assignMember: false, escalateToManager: false, confirmChecklist: false, editTasks: false, checkQc: false, addFiles: false },
};
const VIEW = {
  project: { id: 'p-1', orderNumber: 'FO72354389603', clientName: 'ajchristian', profileName: 'uxfusion', status: 'WIP', dueAt: null, operationTeam: 'Code Crafters', salesTeam: null },
  mySide: 'OPERATION', readOnly: false, issueOpen: false, nextMeeting: null, lastEventId: '1', syncedAt: '2026-12-30T05:00:00.000Z', items: [], events: [],
};

async function mockApi(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-30T20:00:00+06:00'));
  await page.routeWebSocket(/connection\/websocket/, () => {});
  await page.route(/\/api\/v1\//, async (route) => {
    const url = new URL(route.request().url());
    const at = url.pathname.replace('/api/v1', '');
    if (at === '/auth/refresh') return route.fulfill(ok({ accessToken: 'e2e-token' }));
    if (at === '/auth/me') return route.fulfill(ok(ME));
    if (at === '/auth/me/access') return route.fulfill(ok(ACCESS));
    if (at === '/direct-clients/me') return route.fulfill(ok({ roles: [], access: { useChats: false, manageClients: false, automation: false }, nav: { chats: false, clients: false, automation: false, access: false, settings: false, topLevelTab: false }, unread: 0 }));
    if (at === '/work/messages') {
      const rows = url.searchParams.get('unread') === '1' ? ROWS.filter((r) => r.unread) : ROWS;
      return route.fulfill(ok(rows, { page: 1, limit: 20, total: 175, totalPage: 1, unread: 175, archived: 0, archivedUnread: 0 }));
    }
    if (at === '/flow/team-choices') return route.fulfill(ok(TEAMS));
    if (at === '/work/projects/p-1') return route.fulfill(ok(VIEW));
    if (at.startsWith('/flow/projects/p-1')) return route.fulfill(ok(ORDER));
    if (at === '/flow/restricted-words') return route.fulfill(ok({ words: [] }));
    if (at === '/work/quick-phrases') return route.fulfill(ok({ SALES: [], OPERATION: [] }));
    if (at === '/work/projects/p-1/orders') return route.fulfill(ok({ orders: [], totalValueCents: null }));
    if (at === '/work/projects/p-1/work-stage') return route.fulfill(ok({ projectId: 'p-1', workStage: null, openTickets: 0, canQc: false, turn: null }));
    if (at.startsWith('/work/projects/p-1/history')) return route.fulfill(ok({ items: [], events: [], olderCursor: null, newerCursor: null, hasOlder: false, hasNewer: false }));
    if (at === '/notifications/unread-count') return route.fulfill(ok({ count: 0 }));
    return route.fulfill(ok([], { page: 1, limit: 25, total: 0, totalPage: 0 }));
  });
}

for (const size of [
  { name: '1440', width: 1440, height: 900 },
  { name: '390', width: 390, height: 844 },
]) {
  test.describe(`Unread and teams at ${size.width}×${size.height}`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, timezoneId: 'Asia/Dhaka', locale: 'en-US' });
    const shot = (name: string) => path.join(SHOTS, `${name}-${size.name}.png`);
    const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);

    test('unread filter off, then on', async ({ page }) => {
      await mockApi(page);
      await page.goto('/messages');
      const chats = page.getByRole('region', { name: 'Chats' });
      const filter = chats.getByRole('button', { name: 'Show unread only' });
      await expect(chats.getByText('readvaughn')).toBeVisible();
      await expect(chats.getByText('175 unread')).toBeVisible();
      await expect(filter).toHaveAttribute('aria-pressed', 'false');
      await noSideScroll(page);
      await page.screenshot({ path: shot('15'), animations: 'disabled' });

      await filter.click();
      await expect(page).toHaveURL(/unread=1/);
      await expect(filter).toHaveAttribute('aria-pressed', 'true');
      await expect(filter).toHaveText('Unread');
      await expect(chats.getByText('Showing unread chats only · 175')).toBeVisible();
      await expect(chats.getByRole('button', { name: 'Show all' })).toBeVisible();
      await expect(chats.getByText('readvaughn')).toHaveCount(0);
      await noSideScroll(page);
      await page.mouse.move(size.width - 1, size.height - 1);
      await page.screenshot({ path: shot('16'), animations: 'disabled' });
    });

    test('give to teams', async ({ page }) => {
      await mockApi(page);
      await page.goto('/messages?project=p-1');
      await page.getByRole('button', { name: 'More actions' }).click();
      await page.getByRole('menuitem', { name: 'Change team' }).click();
      const dialog = page.getByRole('dialog', { name: 'Give to teams' });
      await expect(dialog.getByRole('heading', { name: 'Give to teams' })).toBeVisible();
      await expect(dialog.getByText('Leader: Md Jusef')).toBeVisible();
      await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(2);
      await expect(dialog.getByRole('button', { name: 'Save · 2 teams' })).toBeEnabled();
      await noSideScroll(page);
      await page.screenshot({ path: shot('17'), animations: 'disabled' });
      await dialog.screenshot({ path: shot('17-dialog'), animations: 'disabled' });
    });
  });
}
