import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

// T-338: Daily log on (FEATURE_DAILY_LOG), as before the switch; the other switches stay off.
vi.mock('../src/lib/auth/features', () => ({ useFeatures: () => ({ clientUpdates: false, ai: false, dailyLog: true }), featuresOf: () => ({ clientUpdates: false, ai: false, dailyLog: true }) }));
vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));

import { ApiError } from '../src/lib/api';
import { ItemBubble } from '../src/components/work/work-history';
import { PostPanel } from '../src/components/work/work-composer';
import type { Item, MeetingPerson, PostInput } from '../src/lib/work/v2';

afterEach(cleanup);

// T-300 (v4 wording 3.1): the type picker above the text box, and each type's look in the thread.
const item = (extra: Partial<Item> = {}): Item => ({
  id: 'i1',
  kind: 'WORK_UPDATE',
  fromSide: 'OPERATION',
  body: 'Homepage is ready for review',
  readyToShare: false,
  status: 'NEW',
  statusChangedAt: null,
  openedByReceiver: true,
  createdAt: '2026-12-07T10:00:00.000Z',
  createdBy: { id: 'u-op', fullName: 'Rakib Hasan' },
  owner: null,
  attachments: [],
  mine: false,
  canSetStatus: false,
  canTakeOver: false,
  canCancel: false,
  ...extra,
});
const actions = { onStatus: vi.fn(), onTakeOver: vi.fn(), onCancel: vi.fn() };
const bubbleOf = (c: HTMLElement) => c.querySelector('[data-kind]') as HTMLElement;
const radio = (name: string) => screen.getByRole('radio', { name });
const choices = () => screen.getAllByRole('radio').map((r) => r.textContent);
const PEOPLE: MeetingPerson[] = [
  { id: 'u-op', fullName: 'Rakib Hasan', side: 'OPERATION' },
  { id: 'u-lead', fullName: 'Lina Akter', side: 'SALES' },
];
const panel = (side: 'SALES' | 'OPERATION', onPost: (i: PostInput) => Promise<void> = async () => {}, loadPeople?: () => Promise<MeetingPerson[]>) =>
  render(<PostPanel side={side} order="ORD-1" onClose={() => {}} onPost={onPost} loadPeople={loadPeople} />);
const post = (name = 'Post update') => fireEvent.click(screen.getByRole('button', { name }));

describe('type picker', () => {
  it('shows Sales only its own types, starting on Message', () => {
    panel('SALES');
    expect(screen.getByRole('radiogroup', { name: 'Type' })).toBeTruthy();
    expect(choices()).toEqual(['Message', 'Client message', 'Client issue', 'Meeting']);
    expect(radio('Message').getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByRole('radio', { name: 'Request info' })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Daily log' })).toBeNull();
  });

  it('shows Operation only its own types, starting on Message', () => {
    panel('OPERATION');
    // T-338 / ADR 0072: Draft and Delivery are back for Operation (a member's goes through QC); no Submit for QC.
    expect(choices()).toEqual(['Message', 'Request info', 'Daily log', 'Draft', 'Delivery', 'Meeting']);
    expect(radio('Message').getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByRole('radio', { name: 'Client issue' })).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Submit for QC' })).toBeNull();
  });

  it('sends each choice as the kind the API takes', async () => {
    const onPost = vi.fn(async () => {});
    panel('SALES', onPost);
    fireEvent.click(radio('Client issue'));
    fireEvent.change(screen.getByLabelText('Client message text'), { target: { value: 'Client is unhappy with the logo' } });
    post('Post message');
    await waitFor(() => expect(onPost).toHaveBeenCalledWith(expect.objectContaining({ kind: 'CLIENT_ISSUE', updateType: 'UPDATE' })));
    await waitFor(() => expect(radio('Message').getAttribute('aria-checked')).toBe('true'));
    cleanup();

    const onOps = vi.fn(async () => {});
    panel('OPERATION', onOps);
    fireEvent.click(radio('Request info'));
    post();
    await waitFor(() => expect(onOps).toHaveBeenCalledWith(expect.objectContaining({ kind: 'ASK_FEEDBACK', body: '' })));
  });

  it('sends the Sales Message as a plain work update and Client message as a client message (T-308)', async () => {
    const onPost = vi.fn(async (_: PostInput) => {});
    panel('SALES', onPost);
    // Ready to share is an Operation box only.
    expect(screen.queryByLabelText('Ready to share with client as-is')).toBeNull();
    fireEvent.change(screen.getByLabelText('Client message text'), { target: { value: 'Client liked the menu' } });
    post('Post message');
    await waitFor(() => expect(onPost).toHaveBeenCalledTimes(1));
    expect(onPost.mock.calls[0][0]).toMatchObject({ kind: 'WORK_UPDATE', updateType: 'UPDATE', body: 'Client liked the menu', readyToShare: false });
    cleanup();
    const onClient = vi.fn(async (_: PostInput) => {});
    panel('SALES', onClient);
    fireEvent.click(radio('Client message'));
    fireEvent.change(screen.getByLabelText('Client message text'), { target: { value: 'Please make the logo bigger' } });
    post('Post message');
    await waitFor(() => expect(onClient).toHaveBeenCalledTimes(1));
    expect(onClient.mock.calls[0][0]).toMatchObject({ kind: 'CLIENT_MESSAGE', updateType: 'UPDATE' });
  });

  it('shows the text box for Request info and sends its text (T-308)', async () => {
    const onPost = vi.fn(async (_: PostInput) => {});
    panel('OPERATION', onPost);
    fireEvent.click(radio('Request info'));
    const box = screen.getByLabelText('Work update text') as HTMLTextAreaElement;
    expect(box.hidden).toBe(false);
    expect(screen.getByText(/choose files/)).toBeTruthy();
    fireEvent.change(box, { target: { value: 'Which logo did the client pick?' } });
    post();
    await waitFor(() => expect(onPost).toHaveBeenCalledWith(expect.objectContaining({ kind: 'ASK_FEEDBACK', body: 'Which logo did the client pick?' })));
  });

  it('shows what the API said when it refuses the post', async () => {
    panel('SALES', async () => {
      throw new ApiError(403, 'Only Operation can send this');
    });
    fireEvent.change(screen.getByLabelText('Client message text'), { target: { value: 'Hello there' } });
    post('Post message');
    expect((await screen.findByRole('alert')).textContent).toBe('Only Operation can send this');
    cleanup();
    panel('SALES', async () => {
      throw new Error('socket hang up');
    });
    fireEvent.change(screen.getByLabelText('Client message text'), { target: { value: 'Hello there' } });
    post('Post message');
    expect((await screen.findByRole('alert')).textContent).toBe("Couldn't save. Try again.");
  });
});

describe('daily log', () => {
  it('has a progress slider from 0 to 100 in steps of 10 and sends the number', async () => {
    const onPost = vi.fn(async () => {});
    panel('OPERATION', onPost);
    expect(screen.queryByRole('slider')).toBeNull();
    fireEvent.click(radio('Daily log'));
    const slider = screen.getByRole('slider') as HTMLInputElement;
    expect([slider.min, slider.max, slider.step]).toEqual(['0', '100', '10']);
    expect(screen.getByText('Progress 0%')).toBeTruthy();
    fireEvent.change(slider, { target: { value: '60' } });
    expect(screen.getByText('Progress 60%')).toBeTruthy();
    // A daily log needs a short note.
    expect((screen.getByRole('button', { name: 'Post update' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Work update text'), { target: { value: 'Built the header' } });
    post();
    await waitFor(() => expect(onPost).toHaveBeenCalledWith(expect.objectContaining({ kind: 'DAILY_LOG', progress: 60, body: 'Built the header' })));
  });

  it('sends no progress with other types', async () => {
    const onPost = vi.fn(async (_: PostInput) => {});
    panel('OPERATION', onPost);
    fireEvent.change(screen.getByLabelText('Work update text'), { target: { value: 'Progress today' } });
    post();
    await waitFor(() => expect(onPost).toHaveBeenCalled());
    expect(onPost.mock.calls[0][0]).not.toHaveProperty('progress');
    expect(onPost.mock.calls[0][0]).not.toHaveProperty('meeting');
  });
});

describe('meeting form', () => {
  it('has Time, Link and a Who joins people picker, and sends them without needing a note', async () => {
    const onPost = vi.fn(async () => {});
    const loadPeople = vi.fn(async () => PEOPLE);
    panel('SALES', onPost, loadPeople);
    expect(screen.queryByLabelText('Time')).toBeNull();
    expect(loadPeople).not.toHaveBeenCalled();
    fireEvent.click(radio('Meeting'));
    expect(screen.getByRole('group', { name: 'Who joins' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Post message' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '2099-01-05T10:30' } });
    fireEvent.change(screen.getByLabelText('Link'), { target: { value: 'https://meet.example.com/abc' } });
    fireEvent.click(await screen.findByLabelText(/Rakib Hasan/));
    expect(loadPeople).toHaveBeenCalledTimes(1);
    post('Post message');
    await waitFor(() =>
      expect(onPost).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'MEETING',
          meeting: { scheduledAt: new Date('2099-01-05T10:30').toISOString(), link: 'https://meet.example.com/abc', joinIds: ['u-op'] },
        }),
      ),
    );
  });

  it('says so when the people list cannot load', async () => {
    panel('SALES', async () => {}, async () => {
      throw new Error('offline');
    });
    fireEvent.click(radio('Meeting'));
    expect(await screen.findByText(/Couldn't load the people/)).toBeTruthy();
  });

  it('asks for a time that has not passed and a real link before sending', () => {
    const onPost = vi.fn(async () => {});
    panel('SALES', onPost);
    fireEvent.click(radio('Meeting'));
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '2020-01-05T10:30' } });
    post('Post message');
    expect(screen.getByRole('alert').textContent).toBe('Pick a time that has not passed yet.');
    fireEvent.change(screen.getByLabelText('Time'), { target: { value: '2099-01-05T10:30' } });
    for (const link of ['meet me there', 'http://meet.example.com/abc']) {
      fireEvent.change(screen.getByLabelText('Link'), { target: { value: link } });
      post('Post message');
      expect(screen.getByRole('alert').textContent).toBe('Paste the full meeting link, starting with https://');
    }
    expect(onPost).not.toHaveBeenCalled();
  });
});

describe('typed bubbles', () => {
  const show = (extra: Partial<Item>, mySide: 'SALES' | 'OPERATION' = 'OPERATION') => render(<ItemBubble item={item(extra)} events={[]} mySide={mySide} first actions={actions} />);

  it('gives a Client issue a red edge and its title', () => {
    const { container } = show({ kind: 'CLIENT_ISSUE', fromSide: 'SALES', body: 'Client is unhappy with the logo' });
    expect(screen.getByText('Client issue')).toBeTruthy();
    expect(bubbleOf(container).className).toContain('border-l-chip-danger-ink');
    expect(screen.getByText('Client is unhappy with the logo')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
  });

  it('gives Request info an amber edge and its title', () => {
    const { container } = show({ kind: 'ASK_FEEDBACK', body: '' }, 'SALES');
    expect(screen.getByText('Request info')).toBeTruthy();
    expect(bubbleOf(container).className).toContain('border-l-chip-warn-ink');
    expect(bubbleOf(container).className).not.toContain('border-l-chip-danger-ink');
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
  });

  it('gives a Daily log its title and a progress bar', () => {
    show({ kind: 'DAILY_LOG', body: 'Built the header', progress: 60, status: null }, 'SALES');
    expect(screen.getByText('Daily log')).toBeTruthy();
    const bar = screen.getByRole('progressbar');
    expect(bar.getAttribute('aria-valuenow')).toBe('60');
    expect((bar.firstElementChild as HTMLElement).style.width).toBe('60%');
    expect(screen.getByText('60%')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
  });

  it('shows a Meeting as a card with the time, the link and who joins', () => {
    const { container } = show({
      kind: 'MEETING',
      fromSide: 'SALES',
      body: '',
      status: null,
      meeting: {
        id: 'm1',
        scheduledAt: '2026-12-09T09:30:00.000Z',
        link: 'https://meet.example.com/abc',
        joinIds: ['u-op', 'u-lead'],
        people: [
          { id: 'u-op', fullName: 'Rakib Hasan' },
          { id: 'u-lead', fullName: 'Lina Akter' },
        ],
      },
    });
    expect(screen.getByText('Meeting')).toBeTruthy();
    const card = container.querySelector('[data-meeting-card]') as HTMLElement;
    expect(card.textContent).toContain('Time');
    expect(card.textContent).toContain('Who joins');
    expect(card.textContent).toContain('Rakib Hasan, Lina Akter');
    expect((screen.getByRole('link', { name: 'https://meet.example.com/abc' }) as HTMLAnchorElement).target).toBe('_blank');
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
  });

  it('does not turn an unsafe meeting link into a link', () => {
    show({ kind: 'MEETING', fromSide: 'SALES', body: '', status: null, meeting: { id: 'm1', scheduledAt: null, link: 'javascript:alert(1)', joins: null } });
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('copies the text only and says Copied', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    show({ kind: 'CLIENT_ISSUE', fromSide: 'SALES', body: 'Client is unhappy with the logo' });
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledWith('Client is unhappy with the logo');
    expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy();
    expect(actions.onStatus).not.toHaveBeenCalled();
  });

  it('gives a Client message the title Client, and Request info shows its text (T-308)', () => {
    show({ kind: 'CLIENT_MESSAGE', fromSide: 'SALES', body: 'Please make the logo bigger' });
    expect(screen.getByText('Client')).toBeTruthy();
    expect(screen.queryByText('Client message')).toBeNull();
    cleanup();
    show({ kind: 'ASK_FEEDBACK', body: 'Which logo did the client pick?' }, 'SALES');
    expect(screen.getByText('Which logo did the client pick?')).toBeTruthy();
  });

  it('gives a plain Message no title, and leaves Draft and Delivery as they were', () => {
    const plain = show({});
    expect(bubbleOf(plain.container).className).not.toContain('border-l-4');
    expect(screen.queryByText('Work update')).toBeNull();
    cleanup();
    show({ fromSide: 'SALES' });
    expect(screen.queryByText('Work update')).toBeNull();
    cleanup();
    const draft = show({ updateType: 'DRAFT' });
    expect(screen.getByText('Draft')).toBeTruthy();
    expect(bubbleOf(draft.container).className).toContain('bg-bubble-draft');
    cleanup();
    const delivery = show({ updateType: 'DELIVERY', canSetStatus: true }, 'SALES');
    expect(bubbleOf(delivery.container).className).toContain('bg-bubble-delivery');
    expect(screen.getByRole('button', { name: 'Copy for client' })).toBeTruthy();
  });
});
