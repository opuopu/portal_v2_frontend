'use client';

import { useEffect, useRef, useState } from 'react';
import { Paperclip, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/controls';
import { Skeleton } from '@/components/ui/feedback';
import { Input } from '@/components/ui/input';
import { refusalFor, sendMessage, sendTemplate, uploadDcFile, useDcLimits, useDcMe, useDcTemplates, type DcUpload } from '@/lib/direct-clients/chat-api';
import type { DcChatHeader, DcMessage, WaTemplate } from '@/lib/direct-clients/types';
import { fillTemplate, newKey } from './format';
import { announceSent, keepDraft, leftAfterSend, recallDraft, setInFlight, useInFlight, useSent } from '@/lib/unsent';

/** What is kept of a client's box while another chat is open. */
type Unsent = { text: string; files: File[] };
const unsentKey = (clientId: string) => `dc:${clientId}`;
/** Takes what was sent out of the kept copy and out of every open box of this client, even one opened again meanwhile. */
const sentOut = (clientId: string, sent: Unsent) => {
  const key = unsentKey(clientId);
  const now = recallDraft<Unsent>(key);
  if (now) {
    const next = { text: leftAfterSend(now.text, sent.text), files: now.files.filter((f) => !sent.files.includes(f)) };
    keepDraft<Unsent>(key, next.text || next.files.length ? next : null);
  }
  announceSent<Unsent>(key, sent);
};

const reason = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

type Props = {
  header: DcChatHeader;
  replyTo: DcMessage | null;
  onCancelReply: () => void;
  onSent: (m: DcMessage) => void;
  /** A send was refused: the window may have closed. */
  onRefused: () => void;
};

/** Free text and files while the 24-hour window is open. */
export function Composer({ header, replyTo, onCancelReply, onSent, onRefused }: Props) {
  const limits = useDcLimits();
  const [text, setText] = useState(() => recallDraft<Unsent>(unsentKey(header.clientId))?.text ?? '');
  const [files, setFiles] = useState<File[]>(() => recallDraft<Unsent>(unsentKey(header.clientId))?.files ?? []);
  // Kept outside the box, so a chat opened again during a slow send cannot send the same text twice.
  const busy = useInFlight(unsentKey(header.clientId));
  const [error, setError] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  // Kept until the message is accepted, so a second try never sends it twice.
  const key = useRef('');
  const uploaded = useRef(new Map<File, DcUpload>());
  const max = limits.data?.textMax ?? 4096;
  const changed = () => {
    key.current = '';
  };

  // The unsent text stays with this client while another chat is open.
  useEffect(() => {
    keepDraft<Unsent>(unsentKey(header.clientId), text || files.length ? { text, files } : null);
  }, [header.clientId, text, files]);
  // Only what was sent leaves the box; anything typed while it went stays.
  useSent<Unsent>(unsentKey(header.clientId), (sent) => {
    setText((t) => leftAfterSend(t, sent.text));
    setFiles((have) => have.filter((f) => !sent.files.includes(f)));
  });

  const add = (picked: File[]) => {
    if (!limits.data) return;
    const refused = picked.map((f) => refusalFor(f, limits.data)).find(Boolean);
    setError(refused ?? '');
    changed();
    setFiles((have) => [...have, ...picked.filter((f) => !refusalFor(f, limits.data))]);
  };

  const send = async () => {
    const body = text.trim();
    if (busy || (!body && files.length === 0)) return;
    const flight = unsentKey(header.clientId);
    const sent = { text, files };
    setInFlight(flight, true);
    setError('');
    try {
      const attachments: DcUpload[] = [];
      for (const file of files) {
        const done = uploaded.current.get(file) ?? (await uploadDcFile(header.clientId, file));
        uploaded.current.set(file, done);
        attachments.push(done);
      }
      key.current ||= newKey();
      const message = await sendMessage(header.clientId, { clientKey: key.current, body: body || undefined, replyToId: replyTo?.id, attachments: attachments.length ? attachments : undefined });
      changed();
      uploaded.current.clear();
      sentOut(header.clientId, sent);
      onCancelReply();
      onSent(message);
    } catch (e) {
      setError(reason(e, 'The message was not sent. Try again.'));
      onRefused();
    } finally {
      setInFlight(flight, false);
    }
  };

  return (
    <div data-popup-avoid className="space-y-2">
      <p className="text-xs text-ink-2">Replies go to the client from the official Sparktech number. The client never sees who wrote them.</p>
      {replyTo && (
        <div className="flex items-center gap-2 rounded-md border-l-[3px] border-theirs bg-subtle pl-2">
          <p className="min-w-0 flex-1 truncate text-xs text-ink-2">
            <b className="text-theirs-text">{replyTo.author}</b>
            {` · ${replyTo.body ?? 'File'}`}
          </p>
          <button type="button" aria-label="Cancel reply" className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-paper focus-visible:outline-[3px] focus-visible:outline-amber" onClick={() => (changed(), onCancelReply())}>
            <X aria-hidden className="h-4 w-4" />
          </button>
        </div>
      )}
      {files.length > 0 && (
        <ul aria-label="Files to send" className="flex flex-wrap gap-2">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex max-w-full items-center rounded-md border border-line pl-3">
              <span className="max-w-[220px] truncate text-xs">{f.name}</span>
              <button
                type="button"
                aria-label={`Remove ${f.name}`}
                disabled={busy}
                className="grid h-10 w-10 shrink-0 place-items-center text-ink-2 focus-visible:outline-[3px] focus-visible:outline-amber"
                onClick={() => {
                  changed();
                  setFiles((have) => have.filter((x) => x !== f));
                }}
              >
                <X aria-hidden className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {(error || limits.isError) && (
        <p role="alert" className="text-xs text-late-text">
          {error || 'Files cannot be attached right now. Reload the page to try again.'}
        </p>
      )}
      <div className="flex items-end gap-2">
        <button
          type="button"
          aria-label="Attach files"
          title="Attach files"
          disabled={busy || !limits.data}
          onClick={() => picker.current?.click()}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-md border border-line bg-paper text-ink-2 hover:bg-subtle focus-visible:outline-[3px] focus-visible:outline-amber disabled:opacity-50"
        >
          <Paperclip aria-hidden className="h-4 w-4" />
        </button>
        <input
          ref={picker}
          type="file"
          multiple
          className="hidden"
          accept={limits.data?.files.map((f) => f.mime).join(',')}
          onChange={(e) => {
            add(Array.from(e.target.files ?? []));
            e.target.value = '';
          }}
        />
        <textarea
          aria-label="Message to the client"
          placeholder="Write a message to the client"
          rows={2}
          maxLength={max}
          value={text}
          onChange={(e) => {
            changed();
            setText(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
          className="max-h-32 min-h-11 min-w-0 flex-1 resize-none rounded-md border border-input bg-background px-3 py-2 text-sm placeholder:text-ink-3 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
        />
        <Button type="button" disabled={busy || (!text.trim() && files.length === 0)} onClick={() => void send()}>
          {busy ? 'Sending…' : 'Send'}
        </Button>
      </div>
    </div>
  );
}

// The server fills these from the client (ADR 0140 §4), so people who may not see the name never type it.
const SERVER_NAME_VAR = /^(name|client_?name|customer_?name|first_?name)$/i;
const autoFilled = (v: string, seesNames: boolean) => !seesNames && SERVER_NAME_VAR.test(v);

// People who may not see names get the project name as the chat title, so it is never taken as the client's name.
const prefill = (t: WaTemplate, header: DcChatHeader, seesNames: boolean): Record<string, string> => {
  const project = seesNames ? (header.subline.split(' · ')[0] ?? '') : header.title;
  return Object.fromEntries(t.variables.map((v) => [v, /project/i.test(v) ? project : /name/i.test(v) && seesNames ? header.title : '']));
};

/** Outside the window only an approved template goes out. */
export function TemplateComposer({ header, who, onSent, onRefused }: { header: DcChatHeader; who: string; onSent: (m: DcMessage) => void; onRefused: () => void }) {
  const templates = useDcTemplates(true);
  const seesNames = useDcMe().data?.roles.some((r) => r === 'SUPER_ADMIN' || r === 'OPS_MANAGER' || r === 'SALES_LEADER') ?? false;
  const [picked, setPicked] = useState('');
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const key = useRef('');
  const list = templates.data ?? [];
  const template = list.find((t) => t.id === picked) ?? list[0];
  const values = template ? { ...prefill(template, header, seesNames), ...typed } : {};
  const ready = Boolean(template) && template!.variables.every((v) => autoFilled(v, seesNames) || values[v]?.trim());
  const preview = template ? { ...values, ...Object.fromEntries(template.variables.filter((v) => autoFilled(v, seesNames)).map((v) => [v, '[client name]'])) } : {};

  const send = async () => {
    if (!template || busy) return;
    setBusy(true);
    setError('');
    try {
      key.current ||= newKey();
      const message = await sendTemplate(header.clientId, { clientKey: key.current, templateId: template.id, variables: values });
      key.current = '';
      setTyped({});
      onSent(message);
    } catch (e) {
      setError(reason(e, 'The template was not sent. Try again.'));
      onRefused();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-h-[50dvh] space-y-3 overflow-y-auto">
      <p className="rounded-lg bg-mine-tint px-3 py-2 text-[13px] text-mine-text">
        {`${who} ${header.windowClosesAt ? "hasn't written in 24 hours" : "hasn't written yet"}, so WhatsApp accepts only an approved template. When they reply, you can write freely again.`}
      </p>
      {templates.isPending ? (
        <Skeleton className="h-11" />
      ) : templates.isError ? (
        <p role="alert" className="text-sm text-late-text">
          The templates could not be loaded.{' '}
          <button type="button" className="h-10 px-2 font-medium underline" onClick={() => void templates.refetch()}>
            Retry
          </button>
        </p>
      ) : !template ? (
        <p className="text-sm text-ink-2">There is no approved template yet. Ask the Super Admin to sync templates.</p>
      ) : (
        <>
          <label className="block space-y-1 text-[13px] font-medium">
            <span>Template</span>
            <Select
              className="w-full"
              value={template.id}
              onChange={(e) => {
                key.current = '';
                setTyped({});
                setPicked(e.target.value);
              }}
            >
              {list.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </label>
          {template.variables.filter((v) => !autoFilled(v, seesNames)).map((v) => (
            <label key={v} className="block space-y-1 text-[13px] font-medium">
              <span>{/^\d+$/.test(v) ? `Value ${v}` : v.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())}</span>
              <Input
                value={values[v] ?? ''}
                maxLength={200}
                onChange={(e) => {
                  key.current = '';
                  setTyped((t) => ({ ...t, [v]: e.target.value }));
                }}
              />
            </label>
          ))}
          <div className="space-y-1">
            <p className="text-[13px] font-medium">Message the client will get</p>
            <p aria-label="Preview" className="min-h-16 rounded-md border border-line bg-paper px-3 py-2 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">
              {fillTemplate(template, preview)}
            </p>
          </div>
          {error && (
            <p role="alert" className="text-xs text-late-text">
              {error}
            </p>
          )}
          <Button type="button" disabled={!ready || busy} onClick={() => void send()}>
            {busy ? 'Sending…' : 'Send template'}
          </Button>
        </>
      )}
    </div>
  );
}
