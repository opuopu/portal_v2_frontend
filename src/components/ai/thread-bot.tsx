'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlignLeft, ArrowRightToLine, Bot, Check, CheckCheck, Copy, ImageUp, Link as LinkIcon, RotateCw, Send, UserCheck, X } from 'lucide-react';
import { ApiError, api } from '@/lib/api';
import { AI_UI_ON } from '@/lib/ai/ai-ui';
import { aiVisible, useAiResult, useAiStatus, type AiRunStart } from '@/lib/ai/ai';
import { PROOF_TYPES, PROOF_TYPE_TEXT, UPLOAD_FAILED_TEXT, checkFile, putFile, type UploadTicket } from '@/lib/ai/upload';
import { prepareFiles } from '@/lib/files/prepare';
import { useFeatures } from '@/lib/auth/features';
import { useSession } from '@/lib/auth/session';
import { invalidateSalesDesk } from '@/lib/work/sales-desk';
import type { ProjectView } from '@/lib/work/v2';
import { cn } from '@/lib/utils';
import { FAILED_TEXT, PAUSED_TEXT, aiErrorLine } from '@/components/ai/ai-bits';
import { ASK_FEATURE, ASK_MAX, parseAnswer } from '@/components/ai/ask-thread';
import { DELIVERY_PROOF_FEATURE, proofWord, type ProofView } from '@/components/ai/delivery-proof';
import { CLIENT_UPDATE_FEATURE, type ClientUpdateView } from '@/components/work/client-update-panel';

// ADR 0078: the thread bot. A round bot button at the bottom right of the thread opens a small chat. Quick questions
// work like quick replies: one tap asks, and the answer comes back as a bot bubble. The bot only drafts; a person
// copies or puts the draft in the reply box and sends it. Hidden for Viewers and while AI is off.

export const THREAD_BOT_FEATURE = 'threadBot';
export type BotSide = 'SALES' | 'OPERATION';
type Quick = {
  id: string;
  label: string;
  feature: string;
  input?: Record<string, unknown>;
  draft?: boolean;
  upload?: boolean;
};

/** The quick questions this person sees, in this order. */
export function quickQuestions(o: { side: BotSide; canWrite: boolean; clientUpdates: boolean; currentOrderId?: string; lead: boolean }): Quick[] {
  const t = (task: string, label: string, draft = false): Quick => ({
    id: task,
    label,
    feature: THREAD_BOT_FEATURE,
    input: { task, side: o.side },
    draft,
  });
  const list: Quick[] = [t('SUMMARY', 'Summarise this thread'), t('OPEN_ITEMS', "What's still open?")];
  if (o.canWrite) list.push(t('NEXT_UPDATE', o.side === 'SALES' ? 'Draft a message to Ops' : 'Draft my next update', true));
  if (o.side === 'SALES' && o.clientUpdates)
    list.push({
      id: 'CLIENT_UPDATE',
      label: 'Draft a client update',
      feature: CLIENT_UPDATE_FEATURE,
      draft: true,
    });
  if (o.side === 'SALES' && o.clientUpdates)
    list.push({
      id: 'CALM',
      label: 'Calm a worried client',
      feature: CLIENT_UPDATE_FEATURE,
      input: { mode: 'calm' },
      draft: true,
    });
  list.push(t('HANDOVER', 'Write a handover note', true), t('DEADLINE_RISK', 'Is the deadline at risk?'), t('MEETINGS', 'Meeting recap'), t('DELIVERY_CHECK', 'Ready to deliver?'));
  if (o.side === 'OPERATION' && o.lead && o.currentOrderId)
    list.push({
      id: 'ORDER_SUMMARY',
      label: 'Order summary',
      feature: 'orderSummary',
      input: { orderId: o.currentOrderId },
    });
  if (o.side === 'SALES' && o.canWrite && o.currentOrderId)
    list.push({
      id: 'PROOF',
      label: 'Check delivery screenshot',
      feature: DELIVERY_PROOF_FEATURE,
      upload: true,
    });
  return list;
}

type Msg =
  | { id: number; who: 'me'; text: string }
  | {
      id: number;
      who: 'bot';
      feature: string;
      input?: Record<string, unknown>;
      resultId: string | null;
      error?: string;
      draft?: boolean;
    }
  | { id: number; who: 'note'; text: string };
type DistOmit<T> = T extends unknown ? Omit<T, 'id'> : never;
type NewMsg = DistOmit<Msg>;

const LIFT_KEY = 'portal-bot-lift';

export function ThreadBot({
  projectId,
  side,
  canWrite,
  currentOrderId,
  lead = false,
  projectKey,
  onUseDraft,
}: {
  projectId: string;
  side: BotSide | null;
  canWrite: boolean;
  currentOrderId?: string;
  lead?: boolean;
  projectKey: readonly unknown[];
  onUseDraft?: (text: string) => void;
}) {
  const { clientUpdates } = useFeatures();
  const status = useAiStatus(side !== null);
  const { user } = useSession();
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const next = useRef(1);
  // The closed button can be dragged up or down, so it never sits on a message; the place is kept on this device.
  const wrap = useRef<HTMLDivElement>(null);
  const [lift, setLift] = useState(0);
  const drag = useRef<{ y: number; from: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  const maxLift = () => Math.max(0, (wrap.current?.clientHeight ?? 0) - 56);
  useEffect(() => {
    const saved = Number(window.localStorage?.getItem(LIFT_KEY));
    // Read once on mount: localStorage is not there during the server render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (Number.isFinite(saved) && saved > 0) setLift(Math.min(saved, maxLift() || saved));
  }, []);

  // A new project starts a new chat: the thread mounts the bot with key={projectId}.
  useEffect(() => {
    const el = list.current;
    if (el && typeof el.scrollTo === 'function') el.scrollTo({ top: el.scrollHeight });
  }, [msgs, open]);

  if (!AI_UI_ON || side === null || !aiVisible(status.data)) return null;
  const paused = status.data?.reason === 'CAPPED';
  const quick = quickQuestions({
    side,
    canWrite,
    clientUpdates,
    currentOrderId,
    lead,
  });
  const firstName = user?.name?.split(' ')[0];

  const push = (m: NewMsg) => setMsgs((xs) => [...xs, { ...m, id: next.current++ } as Msg]);
  const start = async (feature: string, input?: Record<string, unknown>, draft = false) => {
    setBusy(true);
    try {
      const r = await api.request<AiRunStart>('/ai/runs', {
        method: 'POST',
        body: { feature, projectId, ...(input ? { input } : {}) },
      });
      push({ who: 'bot', feature, input, resultId: r.resultId, draft });
    } catch (e) {
      push({
        who: 'bot',
        feature,
        resultId: null,
        error: e instanceof ApiError && e.status === 404 ? 'This is not available to you here.' : aiErrorLine(e),
      });
    } finally {
      setBusy(false);
    }
  };
  const pick = (q: Quick) => {
    if (busy) return;
    if (q.upload) {
      file.current?.click();
      return;
    }
    push({ who: 'me', text: q.label });
    void start(q.feature, q.input, q.draft);
  };
  const ask = () => {
    const text = question.trim();
    if (!text || busy) return;
    setQuestion('');
    push({ who: 'me', text });
    void start(ASK_FEATURE, { question: text });
  };
  const upload = async (chosen: File | undefined) => {
    if (!chosen || !currentOrderId) return;
    const [f] = await prepareFiles([chosen]);
    if (file.current) file.current.value = '';
    if (!f) return;
    push({ who: 'me', text: `Check delivery screenshot: ${f.name}` });
    const bad = checkFile(f, PROOF_TYPES, PROOF_TYPE_TEXT);
    if (bad) {
      push({ who: 'note', text: bad });
      return;
    }
    setBusy(true);
    try {
      const t = await api.request<UploadTicket>('/ai/delivery-proof/upload-url', {
        method: 'POST',
        body: { projectId, contentType: f.type, size: f.size },
      });
      await putFile(t, f);
      setBusy(false);
      await start(DELIVERY_PROOF_FEATURE, {
        orderId: currentOrderId,
        key: t.key,
      });
    } catch (e) {
      setBusy(false);
      push({
        who: 'note',
        text: e instanceof Error && e.message === 'upload failed' ? UPLOAD_FAILED_TEXT : aiErrorLine(e),
      });
    } finally {
      if (file.current) file.current.value = '';
    }
  };

  return (
    <div ref={wrap} className="pointer-events-none absolute top-3 right-3 bottom-3 z-20 flex flex-col items-end justify-end gap-3">
      {open && (
        <section
          role="dialog"
          aria-label="Portal Bot"
          className="pointer-events-auto flex min-h-0 max-h-[720px] w-[min(420px,calc(100vw-32px))] flex-1 flex-col overflow-hidden rounded-2xl bg-paper shadow-md"
        >
          <header className="flex shrink-0 items-center gap-3 bg-dark-bg px-4 py-3 text-dark-text">
            <span aria-hidden className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15">
              <Bot className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">Portal Bot</p>
              <p className="flex items-center gap-1.5 text-xs text-dark-muted">
                <span aria-hidden className={cn('h-1.5 w-1.5 rounded-full', paused ? 'bg-dark-muted' : 'bg-brand')} />
                {paused ? 'Paused for today' : 'Online'}
              </p>
            </div>
            <button
              type="button"
              aria-label="Close Portal Bot"
              onClick={() => setOpen(false)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-dark-muted hover:bg-white/15 hover:text-dark-text"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <div ref={list} className="min-h-0 flex-1 space-y-2.5 overflow-y-auto bg-surface p-3">
            <BotBubble>
              <p>
                Hi{firstName ? ` ${firstName}` : ''}! I read this project and can{' '}
                {side === 'SALES' && clientUpdates
                  ? 'summarise it, list what is open, draft a client update and help calm a worried client.'
                  : 'summarise it, list what is open and draft updates and handover notes.'}{' '}
                I only draft: you check it and send it.
              </p>
            </BotBubble>
            {msgs.map((m) =>
              m.who === 'me' ? (
                <div key={m.id} className="flex justify-end">
                  <p className="max-w-[85%] rounded-2xl rounded-br-md bg-bubble-out px-3 py-2 text-sm break-words text-ink">{m.text}</p>
                </div>
              ) : m.who === 'note' ? (
                <p key={m.id} role="alert" className="px-1 text-xs text-chip-danger-ink">
                  {m.text}
                </p>
              ) : (
                <BotReply
                  key={m.id}
                  msg={m}
                  projectId={projectId}
                  projectKey={projectKey}
                  canWrite={canWrite}
                  locked={busy || paused}
                  onRerun={(input) => void start(m.feature, input, m.draft)}
                  onUseDraft={
                    onUseDraft
                      ? (t) => {
                          setOpen(false);
                          onUseDraft(t);
                        }
                      : undefined
                  }
                />
              ),
            )}
          </div>

          <div className="shrink-0 border-t border-line bg-paper px-3 pt-2 pb-3">
            {paused ? (
              <p role="status" className="py-2 text-sm text-ink-2">
                {PAUSED_TEXT}
              </p>
            ) : (
              <>
                <div aria-label="Quick questions" role="group" className="-mx-1 mb-2 flex max-h-[96px] flex-wrap gap-1.5 overflow-y-auto px-1">
                  {quick.map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      disabled={busy}
                      onClick={() => pick(q)}
                      className="inline-flex items-center gap-1 rounded-full border border-line bg-paper px-2.5 py-1 text-xs font-medium text-ink hover:bg-subtle disabled:opacity-50"
                    >
                      {q.upload && <ImageUp aria-hidden className="h-3.5 w-3.5" />}
                      {q.label}
                    </button>
                  ))}
                </div>
                <input ref={file} type="file" accept="image/*" className="sr-only" aria-label="Delivered screenshot" onChange={(e) => void upload(e.target.files?.[0])} />
                <form
                  className="flex items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    ask();
                  }}
                >
                  <input
                    aria-label="Ask Portal Bot"
                    value={question}
                    maxLength={ASK_MAX}
                    onChange={(e) => setQuestion(e.target.value)}
                    placeholder="Ask about this project…"
                    className="h-9 min-w-0 flex-1 rounded-full bg-surface px-3.5 text-sm text-ink outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
                  />
                  <button
                    type="submit"
                    aria-label="Ask"
                    disabled={!question.trim() || busy}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand text-white hover:bg-brand-pressed disabled:opacity-50"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </form>
              </>
            )}
          </div>
        </section>
      )}
      <button
        type="button"
        aria-label={open ? 'Close Portal Bot' : 'Open Portal Bot'}
        aria-expanded={open}
        title={open ? 'Portal Bot' : 'Portal Bot · drag up or down to move'}
        style={open ? undefined : { marginBottom: lift }}
        onPointerDown={(e) => {
          if (open) return;
          drag.current = { y: e.clientY, from: lift, moved: false };
          e.currentTarget.setPointerCapture?.(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dy = d.y - e.clientY;
          if (!d.moved && Math.abs(dy) < 5) return;
          d.moved = true;
          setLift(Math.min(maxLift(), Math.max(0, d.from + dy)));
        }}
        onPointerUp={() => {
          const d = drag.current;
          drag.current = null;
          dragged.current = !!d?.moved;
          if (d?.moved) window.localStorage?.setItem(LIFT_KEY, String(Math.round(lift)));
        }}
        onClick={() => {
          // The click that ends a drag does not open the bot.
          if (dragged.current) {
            dragged.current = false;
            return;
          }
          setOpen((v) => !v);
        }}
        className="pointer-events-auto inline-flex h-12 w-12 touch-none items-center justify-center rounded-full bg-dark-bg text-dark-text shadow-side hover:bg-white/15 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
      >
        {open ? <X className="h-5 w-5" /> : <Bot className="h-6 w-6" />}
      </button>
    </div>
  );
}

const BUBBLE = 'min-w-0 rounded-[16px] rounded-bl-[6px] bg-paper px-3 py-2.5 text-sm leading-[1.55] break-words text-ink shadow-card';

function BotBubble({ children }: { children: React.ReactNode }) {
  return (
    <div className="max-w-[92%]">
      <div className={BUBBLE}>{children}</div>
    </div>
  );
}

function Typing() {
  return (
    <div role="status" aria-label="Writing" className="inline-flex gap-2 rounded-[16px] bg-paper px-3.5 py-3.5 shadow-card">
      {[0, 1, 2].map((i) => (
        <span key={i} aria-hidden className="h-2.5 w-2.5 animate-pulse rounded-full bg-ink-2" style={{ animationDelay: `${i * 150}ms` }} />
      ))}
    </div>
  );
}

const cut = (s: string, n = 120) => (s.length > n ? `${s.slice(0, n)}…` : s);

// What the model wrote that is not in the sources: shown as a chip the sender must fill in.
const MARKER = /(\[(?:date|price|feature)\?\])/;

function Chip({ children }: { children: string }) {
  return <mark className="rounded bg-chip-warn-bg px-1 text-chip-warn-ink">{children}</mark>;
}

function Marked({ text }: { text: string }) {
  return <p className="whitespace-pre-wrap">{text.split(MARKER).map((part, i) => (i % 2 ? <Chip key={i}>{part}</Chip> : part))}</p>;
}

function MarkerNote({ text }: { text: string }) {
  const found = [...new Set(text.split(MARKER).filter((_, i) => i % 2))];
  if (!found.length) return null;
  return (
    <p className="text-[11px] text-ink-2">
      {found.map((m) => (
        <span key={m}>
          <Chip>{m}</Chip>{' '}
        </span>
      ))}
      = not in the project. Fill {found.length > 1 ? 'them' : 'it'} in before sending.
    </p>
  );
}

function IconAction({ label, icon: Icon, onClick, disabled }: { label: string; icon: typeof Copy; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-line bg-paper text-[var(--chip-plain-ink)] hover:bg-subtle disabled:opacity-50 sm:h-[30px] sm:w-[30px]"
    >
      <Icon aria-hidden className="h-[15px] w-[15px]" />
    </button>
  );
}

/** "Daily log · 28 Dec" */
function sourceText({ label, at }: { label: string; at: string | null }) {
  const d = at ? new Date(at) : null;
  return d && !Number.isNaN(d.getTime()) ? `${label} · ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : label;
}

/** An answer that quotes messages: the paragraph, then a small "N messages" link that shows them. */
function Answer({ answer, ids, projectId, projectKey }: { answer: string; ids: string[]; projectId: string; projectKey: readonly unknown[] }) {
  const qc = useQueryClient();
  const [show, setShow] = useState(false);
  const items = qc.getQueryData<ProjectView>(projectKey as never)?.items ?? [];
  return (
    <div className="max-w-[92%]">
      <div className={BUBBLE}>
        <Marked text={answer} />
      </div>
      {ids.length > 0 && (
        <button type="button" aria-expanded={show} onClick={() => setShow((v) => !v)} className="mt-1.5 inline-flex min-h-10 items-center gap-1 text-[11px] text-brand sm:min-h-0">
          <LinkIcon aria-hidden className="h-3 w-3" />
          <span className="underline underline-offset-2">{ids.length === 1 ? '1 message' : `${ids.length} messages`}</span>
        </button>
      )}
      {show && (
        <ul className="mt-1.5 space-y-1">
          {ids.map((id) => {
            const item = items.find((i) => i.id.toLowerCase() === id);
            return (
              <li key={id} className="rounded-lg bg-paper px-2 py-1 text-xs shadow-card">
                <Link href={`/my-work?project=${projectId}&item=${id}`} className="text-brand underline underline-offset-2">
                  {item ? `“${cut(item.body)}”` : 'Open message'}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <div className="mt-1.5 empty:hidden">
        <MarkerNote text={answer} />
      </div>
    </div>
  );
}

function BotReply({
  msg,
  projectId,
  projectKey,
  canWrite,
  locked,
  onRerun,
  onUseDraft,
}: {
  msg: Extract<Msg, { who: 'bot' }>;
  projectId: string;
  projectKey: readonly unknown[];
  canWrite: boolean;
  locked: boolean;
  onRerun: (input?: Record<string, unknown>) => void;
  onUseDraft?: (text: string) => void;
}) {
  const qc = useQueryClient();
  const res = useAiResult<ClientUpdateView & { result: ProofView; source?: { label: string; at: string | null } }>(msg.resultId);
  const [copied, setCopied] = useState(false);
  const [marked, setMarked] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle');
  if (msg.error)
    return (
      <BotBubble>
        {
          <p role="alert" className="text-chip-danger-ink">
            {msg.error}
          </p>
        }
      </BotBubble>
    );
  const r = res.data;
  if (!r || r.status === 'PENDING')
    return res.error ? (
      <BotBubble>
        {
          <p role="alert" className="text-chip-danger-ink">
            {FAILED_TEXT}
          </p>
        }
      </BotBubble>
    ) : (
      <Typing />
    );
  if (r.status === 'CAPPED') return <BotBubble>{PAUSED_TEXT}</BotBubble>;
  if (r.status !== 'OK')
    return (
      <BotBubble>
        {
          <p role="alert" className="text-chip-danger-ink">
            {r.message ?? FAILED_TEXT}
          </p>
        }
      </BotBubble>
    );

  if (msg.feature === DELIVERY_PROOF_FEATURE && r.result) {
    const p = r.result;
    return (
      <BotBubble>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
          <dt className="text-ink-2">Delivered</dt>
          <dd>{proofWord(p.delivered)}</dd>
          <dt className="text-ink-2">Order ID matches</dt>
          <dd>{proofWord(p.orderIdMatches)}</dd>
          <dt className="text-ink-2">Profile name matches</dt>
          <dd>{proofWord(p.profileNameMatches)}</dd>
        </dl>
        {p.note && <p className="mt-1.5">{p.note}</p>}
        <p className="mt-1.5 text-xs text-ink-2">The order status is not changed. Your KAM sets Delivered.</p>
      </BotBubble>
    );
  }

  const text = typeof r.text === 'string' ? r.text : '';
  // Ask answers, and quick answers that quote messages.
  const parsed = msg.draft ? null : parseAnswer(text);
  if (parsed && (msg.feature === ASK_FEATURE || parsed.ids.length > 0)) return <Answer {...parsed} projectId={projectId} projectKey={projectKey} />;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const markUpdated = async () => {
    setMarked('busy');
    try {
      await api.request(`/work/projects/${projectId}/client-updated`, {
        method: 'POST',
      });
      invalidateSalesDesk(qc);
      setMarked('done');
    } catch {
      setMarked('failed');
    }
  };
  const isClient = msg.feature === CLIENT_UPDATE_FEATURE;
  return (
    <>
      <div className="max-w-[92%]">
        <div className={BUBBLE}>
          <Marked text={text} />
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <IconAction label={copied ? 'Copied' : 'Copy'} icon={copied ? Check : Copy} onClick={() => void copy()} />
          {msg.draft && (
            <>
              {canWrite && onUseDraft && <IconAction label="Use in reply" icon={ArrowRightToLine} onClick={() => onUseDraft(text)} />}
              <IconAction label="Make shorter" icon={AlignLeft} disabled={locked} onClick={() => onRerun({ ...msg.input, style: 'shorter' })} />
              <IconAction label="Write again" icon={RotateCw} disabled={locked} onClick={() => onRerun(msg.input)} />
            </>
          )}
          {isClient && (
            <IconAction
              label={marked === 'done' ? 'Marked as client updated' : 'Mark client as updated'}
              icon={marked === 'done' ? CheckCheck : UserCheck}
              disabled={marked === 'busy' || marked === 'done'}
              onClick={() => void markUpdated()}
            />
          )}
          {r.source && (
            <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-ink-2">
              <LinkIcon aria-hidden className="h-3 w-3" />
              {sourceText(r.source)}
            </span>
          )}
        </div>
        {marked === 'failed' && (
          <p role="alert" className="mt-1 text-xs text-chip-danger-ink">
            Couldn&apos;t save. Try again.
          </p>
        )}
      </div>
      <MarkerNote text={text} />
    </>
  );
}
