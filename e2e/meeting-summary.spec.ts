import { expect, test, type Page } from '@playwright/test';
import { AI_UI_ON } from '../src/lib/ai/ai-ui';

// The buttons are hidden until the AI and Zoom keys are set (src/lib/ai/ai-ui.ts).
test.skip(!AI_UI_ON, 'Portal AI buttons are off');

// The Meetings tab of the order panel and the Meeting summary popup (screens 06-12 of the design): no link → adding →
// summarising → failed, retry → done → popup with and without red flags. Every API call is answered here.
const API = 'http://api.e2e.test/api/v1';
const ok = (data: unknown, meta?: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, message: 'ok', data, meta }) });

const P = '11111111-1111-4111-8111-111111111111';
const M1 = '22222222-2222-4222-8222-222222222222';
const M2 = '33333333-3333-4333-8333-333333333333';
const LINK = 'https://zoom.us/rec/share/9xQ4kLmPz2Rt8vB';

const ME = { id: 'me', name: 'Arif Mahmud Sisir', employeeId: '1001', designation: 'Sales', teamName: 'Sales', departmentName: null };
const PEOPLE = [
  { id: 'a', fullName: 'Arif Mahmud Sisir' },
  { id: 'b', fullName: 'Hasibul Hasan Shanto' },
  { id: 'c', fullName: 'Md. Toki Osmani' },
];
const ORDER = {
  orderId: 'o1', projectId: P, orderNumber: 'FO83857ED9B08', client: 'beloose561', profile: 'uxfusion', service: 'Website', phase: null,
  serviceLine: { id: 'sl', name: 'Web' }, team: { id: 't1', name: 'Code Crafters' }, assignee: { id: 'x', name: 'Md Jusef' }, dueAt: '2027-01-03T17:59:00.000Z', overdue: false,
  step: 'WORK', status: 'inProgress', stepLabel: '60% done', progress: null, openIssue: false, withPerson: { id: 'x', name: 'Md Jusef' }, nextStep: 'Send the delivery.',
  salesPerson: 'Arif Mahmud Sisir', rail: [{ step: 'WORK', label: 'Work', by: 'Md Jusef', state: 'now' }], yourTurn: false, openIssues: [], startedAt: '2026-12-08T05:00:00.000Z', siblings: [],
  details: { service: 'Website', sheetStatus: 'WIP', instructionUrl: null, orderLink: null, lastSyncedAt: null },
  can: { assignTeam: false, assignMember: false, escalateToManager: false, confirmChecklist: false, editTasks: false, checkQc: false, addFiles: false },
};
const VIEW = {
  project: { id: P, orderNumber: 'FO83857ED9B08', clientName: 'beloose561', profileName: 'uxfusion', status: 'WIP', dueAt: null, operationTeam: 'Code Crafters', salesTeam: null },
  mySide: 'SALES', readOnly: false, issueOpen: false, nextMeeting: null, lastEventId: '1', syncedAt: '2026-12-29T05:00:00.000Z', items: [], events: [],
};

const meeting = (id: string, scheduledAt: string, over = {}) => ({ id, scheduledAt, note: null, joins: PEOPLE, scheduledBy: PEOPLE[0], project: null, canChange: false, recordingLink: null, canSetRecordingLink: true, ...over });
const summaryText = 'David approved the homepage design. He wants a blog page added and the brand colours changed to navy and gold. He is worried about the 3 Jan deadline, so the team agreed to send a preview on 31 Dec. The logo in SVG is still missing.';
const RESULT = {
  resultId: 'r1', createdAt: '2026-12-29T08:00:00.000Z', text: summaryText,
  redFlags: [{ type: 'Outside contact', time: '32:14', speaker: 'Arif (Sales)', quote: 'You can message me directly on WhatsApp, +880 17•• ••• 245, outside Fiverr.', why: 'Personal number shared for contact outside the platform.' }],
  notFlagged: [{ time: '18:40', what: "the client shared his Stripe login for his own website's payment page" }],
};

type State = { link: string | null; status: 'NONE' | 'PENDING' | 'OK' | 'FAILED'; reason: string | null };

async function mockApi(page: Page, state: State) {
  const view = (id: string) => {
    const first = id === M1;
    const status = first ? state.status : 'OK';
    return {
      meetingId: id, status, reason: first ? state.reason : null, retrying: false, canSummarise: true,
      recordingLink: first ? state.link : LINK, recordingLinkBy: { id: 'a', fullName: 'Arif Mahmud Sisir' },
      meeting: { scheduledAt: first ? '2026-12-28T15:00:00.000Z' : '2026-12-23T14:00:00.000Z', durationMin: 52, client: 'beloose561' },
      summary: status === 'OK' ? (first ? RESULT : { ...RESULT, redFlags: [], notFlagged: [] }) : null,
    };
  };
  await page.clock.setFixedTime(new Date('2026-12-29T09:00:00.000Z'));
  await page.route(`${API}/**`, async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace('/api/v1', '');
    const method = route.request().method();
    const summary = path.match(/^\/work\/meetings\/([^/]+)\/summary$/);
    if (path === '/auth/refresh') return route.fulfill(ok({ accessToken: 'e2e-token' }));
    if (path === '/auth/me') return route.fulfill(ok(ME));
    if (path === '/auth/me/access') return route.fulfill(ok({ systemRole: 'USER', menu: [], toolPermissions: [], features: { clientUpdates: false, ai: false } }));
    if (path === '/direct-clients/me') return route.fulfill(ok({ roles: [], access: { useChats: false, manageClients: false, automation: false }, nav: { chats: false, clients: false, automation: false, access: false, settings: false, topLevelTab: false }, unread: 0 }));
    if (path === '/ai/status') return route.fulfill(ok({ available: false, reason: 'OFF', message: 'AI is switched off.' }));
    if (summary && method === 'POST') {
      state.status = 'PENDING';
      state.reason = null;
      return route.fulfill(ok({}));
    }
    if (summary) return route.fulfill(ok(view(summary[1])));
    if (path === `/work/meetings/${M1}/recording-link`) {
      state.link = (route.request().postDataJSON() as { link: string }).link;
      return route.fulfill(ok({}));
    }
    if (path.endsWith('/recording')) return route.fulfill(ok({ meetingId: M1, recordingLink: state.link, canSetRecordingLink: true, recording: null, writing: false, lastStatus: null, result: null, assignee: null, tasks: [] }));
    if (path === '/work/meetings') {
      const past = url.searchParams.get('when') === 'past';
      const items = past
        ? [meeting(M1, '2026-12-28T15:00:00.000Z', { recordingLink: state.link }), meeting(M2, '2026-12-23T14:00:00.000Z', { recordingLink: LINK })]
        : [meeting('up', '2026-12-31T04:30:00.000Z', { canChange: true, canSetRecordingLink: false })];
      return route.fulfill(ok({ counts: { upcoming: 1, past: 2 }, items }, { page: 1, limit: 5, total: items.length, totalPage: 1 }));
    }
    if (path.startsWith(`/flow/projects/${P}`)) return route.fulfill(ok(ORDER));
    if (path === '/flow/restricted-words') return route.fulfill(ok({ words: [] }));
    if (path === '/work/quick-phrases') return route.fulfill(ok({ SALES: [], OPERATION: [] }));
    if (path === `/work/projects/${P}`) return route.fulfill(ok(VIEW));
    if (path === `/work/projects/${P}/orders`) return route.fulfill(ok({ orders: [], totalValueCents: null }));
    if (path === `/work/projects/${P}/work-stage`) return route.fulfill(ok({ projectId: P, workStage: null, openTickets: 0, canQc: false, turn: null }));
    if (path.startsWith(`/work/projects/${P}/history`)) return route.fulfill(ok({ items: [], events: [], olderCursor: null, newerCursor: null, hasOlder: false, hasNewer: false }));
    if (path === '/notifications/unread-count') return route.fulfill(ok({ count: 0 }));
    return route.fulfill(ok([], { page: 1, limit: 25, total: 0, totalPage: 0, unread: 0, archived: 0, archivedUnread: 0 }));
  });
}

async function noSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
}

const SIZES = [
  // The panel sits beside the chat on a desktop, and under the order on a phone.
  { name: '1440', width: 1440, height: 900, path: `/messages?project=${P}` },
  { name: '390', width: 390, height: 844, path: `/orders/${P}` },
];

test.use({ timezoneId: 'Asia/Dhaka' });

for (const size of SIZES) {
  test.describe(`Meeting summary at ${size.width}×${size.height}`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test('from no link to the summary', async ({ page }) => {
      const state: State = { link: null, status: 'NONE', reason: null };
      await mockApi(page, state);
      await page.goto(size.path);
      const panel = page.getByRole('complementary', { name: 'Order panel' });
      await panel.getByRole('tab', { name: 'Meetings' }).click();
      const add = panel.getByRole('button', { name: 'Recording link', exact: true });
      await expect(add).toBeVisible();
      await expect(panel.getByRole('button', { name: 'Change time' })).toBeVisible();
      await expect(panel).toHaveScreenshot(`06-no-link-${size.name}.png`);

      await add.click();
      await panel.getByLabel('Zoom recording link').fill(LINK);
      await expect(panel).toHaveScreenshot(`07-adding-${size.name}.png`);

      await panel.getByRole('button', { name: 'Save and summarise' }).click();
      await expect(panel.getByText('Summarising · about 3 min')).toBeVisible();
      await noSidewaysScroll(page);
      await expect(panel).toHaveScreenshot(`08-summarising-${size.name}.png`);

      // The next poll finds the job failed.
      state.status = 'FAILED';
      state.reason = 'NO_TRANSCRIPT';
      await expect(panel.getByRole('button', { name: 'Retry' })).toBeVisible({ timeout: 20_000 });
      await noSidewaysScroll(page);
      await expect(panel).toHaveScreenshot(`09-failed-${size.name}.png`);

      await panel.getByRole('button', { name: 'Retry' }).click();
      await expect(panel.getByText('Summarising · about 3 min')).toBeVisible();
      state.status = 'OK';
      await expect(panel.getByText('1 red flag')).toBeVisible({ timeout: 20_000 });
      await noSidewaysScroll(page);
      await expect(panel).toHaveScreenshot(`10-ready-${size.name}.png`);

      await panel.getByRole('button', { name: 'Summary' }).first().click();
      const dialog = page.getByRole('dialog', { name: 'Meeting summary' });
      await expect(dialog.getByText('Red flag · 1 found')).toBeVisible();
      await noSidewaysScroll(page);
      await expect(page).toHaveScreenshot(`11-summary-flag-${size.name}.png`);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);

      await panel.getByRole('button', { name: 'Summary' }).nth(1).click();
      await expect(dialog.getByText('No red flags in this meeting')).toBeVisible();
      await expect(page).toHaveScreenshot(`12-summary-clean-${size.name}.png`);
    });

    test('the notification address opens the popup', async ({ page }) => {
      await mockApi(page, { link: LINK, status: 'OK', reason: null });
      await page.goto(`/my-work?project=${P}&meetingSummary=${M1}`);
      const dialog = page.getByRole('dialog', { name: 'Meeting summary' });
      await expect(dialog.getByText('Red flag · 1 found')).toBeVisible();
      await dialog.getByRole('button', { name: 'Close' }).click();
      await expect(dialog).toHaveCount(0);
      expect(new URL(page.url()).search).toBe('');
    });
  });
}
