'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { niceWhen } from '@/lib/when';
import { orderPath } from '@/lib/flow/old-links';
import { errText } from './shared';
import { assigneeNames } from '@/lib/assignees';

/** One order waiting in GET /work/qc. The message, its type, who sent it and its files are shown when the server sends them. */
export type QcOrder = {
  orderId: string;
  projectId: string;
  orderNumber: string | null;
  client: string;
  assignee: { id: string; name: string | null } | null;
  /** ADR 0155: every member, earliest first. */
  assignees?: { id: string; name: string | null }[];
  submittedAt: string | null;
  message?: string | null;
  updateType?: 'DRAFT' | 'DELIVERY' | string | null;
  sentBy?: string | null;
  sentAt?: string | null;
  files?: { key: string; name: string; contentType?: string; size?: number }[];
  /** The order's required files: a link has a url, an upload has a key. */
  orderFiles?: { label: string; url: string | null; key: string | null; name: string | null }[];
};
export type QcChecked = { orderId?: string; projectId: string; client: string; orderNumber: string | null; message: string | null; result: 'APPROVED' | 'SENT_BACK'; by: string; at: string };
export type QcCheck = { key: string; label: string };
export type QcList = { checklist: QcCheck[]; orders: QcOrder[]; checked?: QcChecked[] };

/** Opens a stored file through a short-lived address. */
async function openFile(key: string): Promise<void> {
  const { url } = await api.request<{ url: string }>(`/files/download-url?key=${encodeURIComponent(key)}`);
  window.open(url, '_blank', 'noopener');
}

const TYPE_LABEL: Record<string, string> = { DRAFT: 'Draft', DELIVERY: 'Delivery' };

export function QcCard({ order, checks, onDone }: { order: QcOrder; checks: QcCheck[]; onDone: (text: string) => void }) {
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const [back, setBack] = useState(false);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const n = checks.filter((c) => ticked[c.key]).length;
  const all = checks.length > 0 && n === checks.length;
  const sender = order.sentBy ?? assigneeNames(order) ?? null;
  const sentAt = order.sentAt ?? order.submittedAt;

  const send = async (path: string, body: object, text: string) => {
    setBusy(true);
    setError(null);
    try {
      await api.request(`/work/orders/${encodeURIComponent(order.orderId)}/${path}`, { method: 'POST', body });
      onDone(text);
    } catch (e) {
      setError(errText(e));
      setBusy(false);
    }
  };
  const approve = () => void send('qc-pass', { checklist: Object.fromEntries(checks.map((c) => [c.key, true])) }, 'Approved and passed to Sales');
  const sendBack = () => void send('send-back', { notes: notes.trim() }, 'Sent back to the team');

  return (
    <div className="f-job">
      <div className="f-job-head">
        <div className="min-w-0">
          <Link href={orderPath(order.projectId, {})} className="f-name">
            {order.client}
          </Link>
          <small className="f-small">{order.orderNumber ?? 'No order number'}</small>
        </div>
        {order.updateType && <span className="f-chip Y">{TYPE_LABEL[order.updateType] ?? order.updateType}</span>}
      </div>
      <p className="f-small">{[sender && `Sent by ${sender}`, sentAt && niceWhen(sentAt)].filter(Boolean).join(' · ')}</p>
      {order.message && <p className="my-3 whitespace-pre-wrap rounded-lg bg-wash px-3.5 py-3">{order.message}</p>}
      {((order.files?.length ?? 0) > 0 || (order.orderFiles?.length ?? 0) > 0) && (
        <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1">
          {(order.orderFiles ?? []).map((f) => (
            <li key={f.label}>
              {f.url ? (
                <a href={f.url} target="_blank" rel="noopener noreferrer" className="f-link">
                  {f.label}
                </a>
              ) : (
                f.key && (
                  <button type="button" className="f-link" onClick={() => void openFile(f.key!).catch((e) => setError(errText(e)))}>
                    {f.label}
                  </button>
                )
              )}
            </li>
          ))}
          {(order.files ?? []).map((f) => (
            <li key={f.key}>
              <button type="button" className="f-link" onClick={() => void openFile(f.key).catch((e) => setError(errText(e)))}>
                {f.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {!order.message && (
        <p className="my-3">
          <Link href={orderPath(order.projectId, {})} className="f-link">
            Open the order to read the message
          </Link>
        </p>
      )}
      <fieldset className="mb-3">
        <legend className="sr-only">Checks for {order.client}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {checks.map((c) => (
            <label key={c.key} className="f-pick">
              <input type="checkbox" checked={!!ticked[c.key]} onChange={(e) => setTicked((t) => ({ ...t, [c.key]: e.target.checked }))} />
              <span>{c.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {back && (
        <div className="mb-3">
          <label htmlFor={`why-${order.orderId}`} className="f-small">
            What needs fixing?
          </label>
          <textarea
            id={`why-${order.orderId}`}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            maxLength={2000}
            className="mt-1 w-full rounded-lg border border-line bg-card px-3 py-2"
          />
        </div>
      )}
      {error && (
        <p role="alert" className="mb-2 text-sm text-late">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={!all || busy} onClick={approve}>
          {`Approve (${n} of ${checks.length} checked)`}
        </Button>
        {back ? (
          <Button type="button" variant="outline" disabled={!notes.trim() || busy} onClick={sendBack}>
            Send back
          </Button>
        ) : (
          <Button type="button" variant="outline" disabled={busy} onClick={() => setBack(true)}>
            Send back…
          </Button>
        )}
      </div>
    </div>
  );
}
