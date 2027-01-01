'use client';

import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PopupStack } from '@/components/notifications/popup-stack';
import { dcKeys } from '@/lib/direct-clients/chat-api';
import { addCard, cardFromNotice, type PopCard } from '@/lib/notifications/popup';
import type { AppNotification } from '@/lib/realtime/notifications';

// Dev only. Sample notices through the real card builder and stack; cards stay until closed.

const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const n = (id: string, type: string, payload: Record<string, unknown>, min = 0): AppNotification => ({ id, type, payload, readAt: null, createdAt: at(min) });

const SAMPLES: Record<string, AppNotification> = {
  message: n('s1', 'WORK_ITEM_NEW', { projectId: 'p1', actorName: 'Suporna Talukder', fromSide: 'SALES', clientName: 'l_masoli', orderNumber: 'FO1E1C327043', teamName: 'Team Astra', preview: 'Client asked if the iOS build can go out today. Can you confirm the SDK fix is in?' }),
  whatsapp: n('s2', 'dc.reply_reminder', { clientId: 'c1', clientName: 'Opu (client)', projectName: 'Test project', preview: 'Hi, I just sent the logo files. Please check and let me know.' }),
  ticket: n('s3', 'TICKET_ESCALATED', { projectId: 'p2', ticketId: 't1', clientName: 'dontommyk', orderNumber: 'FO7A21', teamName: 'Game Rangers', text: 'No reply from Operation for 2 hours. The ticket moved to the Lead.' }, 2),
  issue: n('s4', 'ISSUE_RAISED', { projectId: 'p3', issueId: 'i1', actorName: 'Nadia Rahman', fromSide: 'SALES', clientName: 'jonig09', orderNumber: 'FO55C0', text: 'Client may cancel: the last two drafts missed the brief.' }, 5),
  qc: n('s5', 'QC_WAITING', { projectId: 'p4', actorName: 'Rakib Hasan', fromSide: 'OPERATION', clientName: 'asariceva', orderNumber: 'FO3D10', teamName: 'Quantum Alliance', text: 'Delivery files are ready for your check.' }, 1),
  team: n('s6', 'ORDER_ADDED', { projectId: 'p5', orderNumber: 'FO101', clientName: 'harbor_co', needsTeam: true, text: 'New order #FO101 on harbor_co. Delivered By is empty.' }),
};

const toCard = (key: number, kind: string, count = 1) => cardFromNotice(SAMPLES[kind], { key, href: '/my-work', count, showText: true, group: count > 1 ? 'g' : undefined });

export function PopupPreview() {
  const [qc] = useState(() => {
    const client = new QueryClient();
    client.setQueryData(dcKeys.header('c1'), { canSend: true, windowOpen: true, windowClosesAt: null });
    return client;
  });
  const [cards, setCards] = useState<PopCard[]>([]);
  const [next, setNext] = useState(1);
  const add = (kind: string, count = 1) => {
    setCards((c) => addCard(c, toCard(next, kind, count)));
    setNext((k) => k + 1);
  };
  const five = () => {
    let c: PopCard[] = [];
    ['ticket', 'issue', 'qc', 'message', 'whatsapp'].forEach((k, i) => (c = addCard(c, toCard(next + i, k))));
    setCards(c);
    setNext((k) => k + 5);
  };
  const btn = 'h-10 rounded-lg border border-line bg-card px-4 text-sm font-medium text-ink hover:bg-wash';
  return (
    <QueryClientProvider client={qc}>
      <main className="min-h-dvh bg-page p-6">
        <h1 className="text-lg">On-screen notification preview</h1>
        <div className="mt-4 flex flex-wrap gap-2">
          {Object.keys(SAMPLES).map((k) => (
            <button key={k} type="button" className={btn} onClick={() => add(k)}>
              {k}
            </button>
          ))}
          <button type="button" className={btn} onClick={() => add('message', 3)}>
            3 grouped
          </button>
          <button type="button" className={btn} onClick={five}>
            5 at once
          </button>
          <button type="button" className={btn} onClick={() => setCards([])}>
            Clear
          </button>
        </div>
        {/* Cards stay on screen here so they can be looked at; Clear removes them. */}
        <PopupStack cards={cards} onClose={() => undefined} onCloseAll={() => setCards([])} />
      </main>
    </QueryClientProvider>
  );
}
