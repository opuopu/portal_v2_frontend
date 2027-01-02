import type { AppNotification } from './notifications';
import { chatPath } from '@/lib/flow/old-links';

// ADR 0037: what a live notification links to, whether it may pop up, and the in-page signal that tells an
// open project to fetch its news (merged into the history live) and the list to count changed projects.

type Payload = Record<string, unknown>;
const payloadOf = (n: Pick<AppNotification, 'payload'>): Payload => (n.payload && typeof n.payload === 'object' ? (n.payload as Payload) : {});
const str = (p: Payload, k: string): string | null => (typeof p[k] === 'string' && p[k] ? (p[k] as string) : null);

/** The page a notification opens: the exact My Work item, meeting, issue, the chat message, or My Work. */
export function noticeHref(n: Pick<AppNotification, 'type' | 'payload'>): string {
  const p = payloadOf(n);
  // ADR 0140: Direct Clients notices open the chat; an unassigned client opens its client page.
  if (n.type.startsWith('dc.')) {
    const client = str(p, 'clientId');
    if (!client) return '/direct-clients/chats';
    return n.type === 'dc.unassigned_client' ? `/direct-clients/clients/${client}` : `/direct-clients/chats?client=${client}`;
  }
  if (n.type === 'ORDER_MENTION') {
    const project = str(p, 'projectId');
    return project ? chatPath(project, { order: str(p, 'orderId') ?? undefined, item: str(p, 'itemId') ?? undefined }) : '/messages';
  }
  if (n.type === 'CHAT_MENTION') {
    const c = str(p, 'conversationId');
    const m = str(p, 'messageId');
    return c ? `/chat/${c}${m ? `?m=${m}` : ''}` : '/chat';
  }
  // ADR 0123: BDT updates open Messages (the holder side) or the Updates list (the BDT sender, ADR 0124).
  if (n.type === 'BDT_UPDATE_NEW') return `/messages?bdt=1${str(p, 'bdtUpdateId') ? `&update=${str(p, 'bdtUpdateId')}` : ''}`;
  if (n.type === 'BDT_UPDATE_SENT') return '/bdt';
  const project = str(p, 'projectId');
  // ADR 0043: meetings and issues open their own pages at the exact row.
  const meeting = str(p, 'meetingId');
  if (meeting) return `/meetings?meeting=${meeting}`;
  const issue = str(p, 'issueId');
  if (issue) return project ? `/issues?projectId=${project}&issue=${issue}` : `/issues?issue=${issue}`;
  // A new project for the team, or a person added to one, opens the Projects page: there is no thread yet on My tickets.
  if (n.type === 'ISSUES_OPEN') return '/issues';
  if (n.type === 'PROJECT_BULK_ASSIGNED') return '/projects';
  if (project && (n.type === 'PROJECT_TEAM_CHANGED' || n.type === 'PROJECT_ASSIGNED')) return `/projects/${project}`;
  if (!project) return '/my-work';
  const item = str(p, 'itemId');
  return `/my-work?project=${project}${item ? `&item=${item}` : ''}`;
}

/** The project a notification is about, if any. */
export const noticeProject = (n: Pick<AppNotification, 'payload'>): string | null => str(payloadOf(n), 'projectId');

/** Quick updates and status changes say popup: false; they never make a browser notification. */
export const isPopup = (n: Pick<AppNotification, 'payload'>): boolean => payloadOf(n).popup !== false;

export const WORK_NOTICE_EVENT = 'portal:work-notice';

/** 'notice': a message, status or other project notice. 'changed': the project was closed or reopened (its list place moves). */
export type WorkNoticeKind = 'notice' | 'changed';

/** `counted` false: the person's own action or a reconnect, which the "projects updated" bar does not count. */
export function emitWorkNotice(projectId: string | null, counted = true, kind: WorkNoticeKind = 'notice'): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(WORK_NOTICE_EVENT, { detail: { projectId, counted, kind } }));
}

/** Calls `cb` with the project id of every live My Work notification (null after a reconnect: check everything). */
export function onWorkNotice(cb: (projectId: string | null, counted: boolean, kind: WorkNoticeKind) => void): () => void {
  const handler = (e: Event) =>
    cb(
      ((e as CustomEvent).detail?.projectId as string | null) ?? null,
      (e as CustomEvent).detail?.counted !== false,
      (e as CustomEvent).detail?.kind === 'changed' ? 'changed' : 'notice',
    );
  window.addEventListener(WORK_NOTICE_EVENT, handler);
  return () => window.removeEventListener(WORK_NOTICE_EVENT, handler);
}
