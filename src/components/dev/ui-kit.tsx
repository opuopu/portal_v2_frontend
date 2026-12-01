'use client';

import { useEffect, useState } from 'react';
import { CalendarDays, CircleAlert, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog } from '@/components/ui/dialog';
import { MultiSelect, SearchInput, Segmented, Select } from '@/components/ui/controls';
import { Avatar, Chip, CountBadge } from '@/components/ui/display';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { EmptyState, ErrorState, Skeleton, TOAST_MS, Toast } from '@/components/ui/feedback';
import { RowMenu } from '@/components/ui/menu';
import { Bubble, DateDivider, FileCard, ListRow, LogLine, MessageGroup, SystemNote } from '@/components/ui/conversation';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2>{title}</h2>
      <div className="rounded-xl border border-line bg-paper p-4">{children}</div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 py-2">
      <span className="w-28 shrink-0 text-xs text-ink-2">{label}</span>
      {children}
    </div>
  );
}

const swatches = [
  ['surface', 'bg-surface'],
  ['paper', 'bg-paper'],
  ['line', 'bg-line'],
  ['subtle', 'bg-subtle'],
  ['ink', 'bg-ink'],
  ['ink-2', 'bg-ink-2'],
  ['ink-3', 'bg-ink-3'],
  ['brand', 'bg-brand'],
  ['brand-2', 'bg-brand-2'],
  ['brand-soft', 'bg-brand-soft'],
];

/** Every shared component in all its states. Development reference only. */
export function UiKit() {
  const [tab, setTab] = useState('open');
  const [view, setView] = useState('updates');
  const [dialog, setDialog] = useState<'plain' | 'danger' | null>(null);
  const [toast, setToast] = useState(false);
  const [search, setSearch] = useState('');
  const [multi, setMulti] = useState<string[]>(['a']);
  const [selected, setSelected] = useState('Hamza Khan');

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(false), TOAST_MS);
    return () => clearTimeout(t);
  }, [toast]);

  return (
    <div className="min-h-screen bg-surface">
      <div className="mx-auto max-w-4xl space-y-8 px-4 py-8">
        <header>
          <h1>UI kit</h1>
          <p className="text-[13px] text-ink-2">Design system reference (ADR 0042). Development only.</p>
        </header>

        <Section title="Type">
          <p className="text-xl font-semibold">Page title 20/600</p>
          <p className="text-base font-semibold">Section title 16/600</p>
          <p className="text-sm">Body 14/400, line height 1.5. The quick brown fox jumps over the lazy dog.</p>
          <p className="text-[13px] text-ink-2">Secondary 13/400</p>
          <p className="text-xs text-ink-2">Small 12/400</p>
          <p className="text-[11px] font-medium text-ink-2">Tiny 11/500</p>
        </Section>

        <Section title="Colour tokens">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {swatches.map(([name, cls]) => (
              <div key={name} className="text-xs">
                <div className={`h-10 rounded-lg border border-line ${cls}`} />
                <div className="mt-1 text-ink-2">{name}</div>
              </div>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Chip tone="new">New</Chip>
            <Chip tone="ack">Acknowledged</Chip>
            <Chip tone="done">Done</Chip>
            <Chip tone="warn">Warning</Chip>
            <Chip tone="danger">Danger</Chip>
            <Chip>Neutral</Chip>
          </div>
        </Section>

        <Section title="Buttons">
          <Row label="Primary">
            <Button>Save</Button>
            <Button disabled>Disabled</Button>
            <Button size="sm">Small</Button>
          </Row>
          <Row label="Secondary">
            <Button variant="outline">Cancel</Button>
            <Button variant="outline" disabled>
              Disabled
            </Button>
            <Button variant="outline" size="sm">
              Small
            </Button>
          </Row>
          <Row label="Ghost">
            <Button variant="ghost">Refresh</Button>
            <Button variant="ghost" disabled>
              Disabled
            </Button>
            <Button variant="ghost" size="sm">
              Small
            </Button>
          </Row>
          <Row label="Danger">
            <Button variant="destructive">Close project</Button>
            <Button variant="destructive" disabled>
              Disabled
            </Button>
            <Button variant="destructive" size="sm">
              Small
            </Button>
          </Row>
        </Section>

        <Section title="Inputs, selects, search">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="k-default" className="text-[13px] font-medium">
                Default
              </label>
              <Input id="k-default" placeholder="Placeholder" />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="k-filled" className="text-[13px] font-medium">
                Filled
              </label>
              <Input id="k-filled" defaultValue="Employee 1042" />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="k-error" className="text-[13px] font-medium">
                Error
              </label>
              <Input id="k-error" defaultValue="abc" aria-invalid />
              <p role="alert" className="text-[13px] text-chip-danger-ink">
                Enter at least 6 characters.
              </p>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="k-disabled" className="text-[13px] font-medium">
                Disabled
              </label>
              <Input id="k-disabled" defaultValue="Locked" disabled />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="k-select" className="text-[13px] font-medium">
                Select
              </label>
              <Select id="k-select" defaultValue="ops">
                <option value="ops">Operation</option>
                <option value="sales">Sales</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="k-select-d" className="text-[13px] font-medium">
                Select, disabled
              </label>
              <Select id="k-select-d" disabled>
                <option>Operation</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <span className="text-[13px] font-medium">Multi-select</span>
              <MultiSelect
                label="Teams"
                value={multi}
                onChange={setMulti}
                options={[
                  { value: 'a', label: 'Team Alpha' },
                  { value: 'b', label: 'Team Beta' },
                  { value: 'c', label: 'Team Gamma' },
                ]}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="k-search" className="text-[13px] font-medium">
                Search
              </label>
              <SearchInput id="k-search" placeholder="Search projects" value={search} onChange={(e) => setSearch(e.target.value)} onClear={() => setSearch('')} />
            </div>
          </div>
        </Section>

        <Section title="Segmented tabs">
          <div className="space-y-3">
            <Segmented
              label="Tabs"
              value={tab}
              onChange={setTab}
              options={[
                { value: 'open', label: 'Open', count: 7 },
                { value: 'wip', label: 'WIP', count: 12 },
                { value: 'maint', label: 'Maintenance', count: 3 },
                { value: 'done', label: 'Delivered' },
              ]}
            />
            <div className="max-w-xs">
              <Segmented
                label="View"
                value={view}
                onChange={setView}
                options={[
                  { value: 'updates', label: 'Updates' },
                  { value: 'log', label: 'Full log' },
                ]}
              />
            </div>
          </div>
        </Section>

        <Section title="Chips, badges, avatars">
          <Row label="Status chips">
            <Chip tone="new">New</Chip>
            <Chip tone="ack">Acknowledged</Chip>
            <Chip tone="done">Done</Chip>
            <Chip tone="warn">Waiting</Chip>
            <Chip tone="danger">Late</Chip>
          </Row>
          <Row label="Filter chips">
            <Chip onRemove={() => {}}>Team: Alpha</Chip>
            <Chip onRemove={() => {}}>Missing amount</Chip>
          </Row>
          <Row label="Count badges">
            <CountBadge count={3} />
            <CountBadge count={120} />
            <CountBadge count={2} late />
          </Row>
          <Row label="Avatars">
            <Avatar name="Hamza Khan" size="sm" />
            <Avatar name="Hamza Khan" />
            <Avatar name="Sara" size="lg" />
          </Row>
        </Section>

        <Section title="Table">
          <div className="max-h-64 overflow-auto rounded-lg border border-line">
            <Table>
              <thead>
                <tr>
                  <Th>Name</Th>
                  <Th>Team</Th>
                  <Th>Status</Th>
                  <Th className="w-12" />
                </tr>
              </thead>
              <tbody>
                {[
                  ['Hamza Khan', 'Alpha', 'done'],
                  ['Sara Ali', 'Beta', 'new'],
                  ['Bilal Ahmed', 'Alpha', 'ack'],
                ].map(([n, t, s]) => (
                  <Tr key={n}>
                    <Td>
                      <span className="flex items-center gap-2">
                        <Avatar name={n} size="sm" />
                        {n}
                      </span>
                    </Td>
                    <Td className="text-ink-2">{t}</Td>
                    <Td>
                      <Chip tone={s as 'done' | 'new' | 'ack'}>{s === 'done' ? 'Done' : s === 'new' ? 'New' : 'Acknowledged'}</Chip>
                    </Td>
                    <Td className="text-right">
                      <RowMenu items={[{ label: 'Edit', onSelect: () => {} }, { label: 'Remove', onSelect: () => {}, danger: true }]} />
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </div>
        </Section>

        <Section title="Dialog and toast">
          <div className="flex flex-wrap gap-3">
            <Button variant="outline" onClick={() => setDialog('plain')}>
              Open dialog
            </Button>
            <Button variant="outline" onClick={() => setDialog('danger')}>
              Open destructive dialog
            </Button>
            <Button variant="outline" onClick={() => setToast(true)}>
              Show toast
            </Button>
          </div>
        </Section>

        <Section title="Empty, loading, error">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-lg border border-line">
              <EmptyState text="No projects yet." action={{ label: 'Add project', onClick: () => {} }} />
            </div>
            <div className="space-y-2 rounded-lg border border-line p-3">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-5/6" />
            </div>
            <ErrorState text="Could not load projects." onRetry={() => {}} />
          </div>
        </Section>

        <Section title="List rows">
          <div className="divide-y divide-line overflow-hidden rounded-lg border border-line">
            {[
              { name: 'Hamza Khan', preview: 'Please confirm the delivery date for the order', time: '10:42', unread: 3 },
              { name: 'Sara Ali', preview: 'Sent the revised design', time: 'Yesterday', unread: 0 },
              { name: 'Bilal Ahmed', preview: 'Waiting on client reply', time: '3d late', unread: 1, late: true },
            ].map((r) => (
              <ListRow key={r.name} {...r} selected={selected === r.name} onClick={() => setSelected(r.name)} />
            ))}
          </div>
        </Section>

        <Section title="Conversation">
          <div className="space-y-3 rounded-lg bg-chat-wallpaper p-4">
            <DateDivider label="Today" />
            <MessageGroup name="Sara Ali" side="Sales">
              <Bubble kind="Client message" chip={<Chip tone="new">New</Chip>} time="10:41">
                Client asks for the revised file by Friday. Averyveryveryveryveryveryveryverylongwordthatmustwrapwithoutbreakingthelayout
              </Bubble>
              <Bubble time="10:42">Second message in the same run, 2px below.</Bubble>
              <Bubble kind="Client message" time="10:43">
                <div className="flex flex-wrap gap-2">
                  <FileCard name="brief-v2.pdf" size="1.2 MB" />
                  <FileCard name="logo-final.png" size="340 KB" />
                </div>
              </Bubble>
            </MessageGroup>
            <MessageGroup name="Hamza Khan" side="Operation" mine>
              <Bubble mine kind="Work update" chip={<Chip tone="ack">Acknowledged</Chip>} time="10:50">
                On it. Will send the file this afternoon.
              </Bubble>
              <LogLine>Acknowledged by Hamza Khan, 10:50</LogLine>
              <Bubble mine time="10:51">
                Quick update in the same run.
              </Bubble>
            </MessageGroup>
            <SystemNote icon={<CalendarDays aria-hidden />}>Meeting scheduled for Fri 14:00 by Sara Ali</SystemNote>
            <SystemNote icon={<CircleAlert aria-hidden />}>Issue raised by Hamza Khan</SystemNote>
            <SystemNote icon={<Lock aria-hidden />}>Closed by Sara Ali</SystemNote>
          </div>
        </Section>
      </div>

      {dialog === 'plain' && (
        <Dialog title="Rename project" onClose={() => setDialog(null)}>
          <p className="mb-4 text-sm text-ink-2">Choose a short name people will recognise.</p>
          <Input aria-label="Name" defaultValue="Order 1042" />
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDialog(null)}>
              Cancel
            </Button>
            <Button onClick={() => setDialog(null)}>Save</Button>
          </div>
        </Dialog>
      )}
      {dialog === 'danger' && (
        <Dialog title="Close this project?" onClose={() => setDialog(null)}>
          <p className="mb-5 text-sm text-ink-2">It leaves the Open tab for both sides. Any new message reopens it.</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDialog(null)}>
              Keep open
            </Button>
            <Button variant="destructive" onClick={() => setDialog(null)}>
              Close project
            </Button>
          </div>
        </Dialog>
      )}
      {toast && (
        <div className="fixed bottom-6 left-1/2 z-40 -translate-x-1/2">
          <Toast>Saved. Closing in 4 seconds.</Toast>
        </div>
      )}
    </div>
  );
}
