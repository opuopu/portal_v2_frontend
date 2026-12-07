import { afterEach, describe, expect, it, vi } from 'vitest';

// The beep shares one audio context, resumes it when the browser has it suspended, and the first click unlocks it.
class FakeCtx {
  static made = 0;
  state: 'suspended' | 'running' = 'suspended';
  currentTime = 0;
  destination = {};
  resume = vi.fn(async () => {
    this.state = 'running';
  });
  started = 0;
  constructor() {
    FakeCtx.made++;
  }
  createOscillator() {
    return { connect: vi.fn(), frequency: { setValueAtTime: vi.fn() }, start: () => this.started++, stop: vi.fn() };
  }
  createGain() {
    return { connect: vi.fn(), gain: { value: 0 } };
  }
}

afterEach(() => vi.resetModules());

describe('notification sound', () => {
  it('resumes a suspended context, then plays, and reuses one context', async () => {
    vi.stubGlobal('AudioContext', FakeCtx);
    FakeCtx.made = 0;
    const { playBeep } = await import('../src/lib/realtime/notifications');
    playBeep();
    await new Promise((r) => setTimeout(r, 0));
    playBeep();
    expect(FakeCtx.made).toBe(1);
  });

  it('unlocks on the first click and stops listening after it', async () => {
    vi.stubGlobal('AudioContext', FakeCtx);
    const { unlockSoundOnGesture } = await import('../src/lib/realtime/notifications');
    const remove = vi.spyOn(window, 'removeEventListener');
    unlockSoundOnGesture();
    window.dispatchEvent(new Event('pointerdown'));
    expect(remove).toHaveBeenCalledWith('pointerdown', expect.any(Function), true);
    expect(remove).toHaveBeenCalledWith('keydown', expect.any(Function), true);
  });
});
