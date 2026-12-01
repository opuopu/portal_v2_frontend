import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Composer } from '../src/components/chat/composer';

afterEach(cleanup);

describe('Composer send button', () => {
  it('is disabled with an empty box and enabled once text is typed', () => {
    render(<Composer conversationId="send-button-c1" onSend={vi.fn()} />);
    const send = screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText('Type a message'), { target: { value: 'hello' } });
    expect(send.disabled).toBe(false);
  });
});
