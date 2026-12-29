/* Service worker for push notifications (ADR 0029, ADR 0043).
 * One notification per tag (a chat, or "work-<projectId>" for a project): the next one replaces it and,
 * for a project, reads "3 new updates · <project>". A click focuses an open portal tab and asks it to open
 * the link, or opens a new window at the link. It caches nothing and handles no fetches. */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// Only these pages are opened, whatever the payload says. Same list as src/lib/notifications/deep-link.ts.
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const DEEP_LINKS = [
  new RegExp('^/chat/' + UUID + '$', 'i'),
  new RegExp('^/my-work\\?project=' + UUID + '(&item=' + UUID + ')?$', 'i'),
  /^\/my-work(\?tab=meetings)?$/,
  new RegExp('^/my-work\\?project=' + UUID + '&meetingSummary=' + UUID + '$', 'i'),
  new RegExp('^/meetings(\\?meeting=' + UUID + ')?$', 'i'),
  new RegExp('^/issues(\\?projectId=' + UUID + '(&issue=' + UUID + ')?|\\?issue=' + UUID + ')?$', 'i'),
  /^\/activity$/,
  new RegExp('^/projects(/' + UUID + ')?$', 'i'),
  new RegExp('^/direct-clients/chats\\?client=' + UUID + '$', 'i'),
  new RegExp('^/direct-clients/clients/' + UUID + '$', 'i'),
];
const safeUrl = (url) => (typeof url === 'string' && DEEP_LINKS.some((r) => r.test(url)) ? url : '/activity');

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const tag = typeof data.tag === 'string' && data.tag ? data.tag : 'portal';
  const title = typeof data.title === 'string' && data.title ? data.title : 'Portal';
  const body = typeof data.body === 'string' ? data.body : '';
  const projectName = typeof data.projectName === 'string' ? data.projectName : '';
  const url = safeUrl(data.url);
  event.waitUntil(
    self.registration.getNotifications({ tag }).then((open) => {
      const count = open.reduce((n, x) => Math.max(n, (x.data && x.data.count) || 1), 0) + 1;
      let shownTitle = title;
      let shown = body;
      let target = url;
      if (count > 1 && projectName) {
        // A project's notifications collapse into one: "3 new updates · <project>", opening the project.
        shownTitle = count + ' new updates · ' + projectName;
        target = url.replace(/&item=[^&]*$/, '');
      } else if (count > 1) {
        shown = body ? body + '\n' + count + ' new messages' : count + ' new messages';
      }
      return self.registration.showNotification(shownTitle, {
        body: shown,
        tag,
        renotify: true,
        icon: '/icons/icon-192.png',
        badge: '/icons/icon-192.png',
        data: { url: safeUrl(target), count },
      });
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = safeUrl(event.notification.data && event.notification.data.url);
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const mine = windows.filter((w) => new URL(w.url).origin === self.location.origin);
      const tab = mine.find((w) => w.focused) || mine.find((w) => w.visibilityState === 'visible') || mine[0];
      if (tab) {
        // The open tab opens the link itself (no reload); a tab with an expired session goes to login and back.
        tab.postMessage({ type: 'portal:navigate', url });
        return tab.focus();
      }
      return self.clients.openWindow(url);
    }),
  );
});
