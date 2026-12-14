import { describe, expect, it } from 'vitest';
import type { Access } from '../src/lib/auth/access';
import { askWho, forViewer } from '../src/lib/auth/wording';
import { endShiftText } from '../src/lib/shifts';

// 2026-12-14: a Lead is never told to ask "your Lead" or that tickets go "to your Lead".
const as = (capabilities: Access['capabilities']): Access => ({ systemRole: 'USER', menu: [], toolPermissions: [], capabilities });

describe('wording for the viewer', () => {
  it('a member asks their Lead; a Lead asks their Manager; above that the Super Admin', () => {
    expect(askWho(as({}))).toBe('your Lead');
    expect(askWho(as({ isTeamLead: true, canSeeDashboard: true }))).toBe('your Manager');
    expect(askWho(as({ canSeeDashboard: true }))).toBe('the Super Admin');
  });
  it('rewords "Ask your Lead" and "tell your Lead" only for a Lead or above', () => {
    const t = 'Something went wrong. Try again. If it keeps happening, tell your Lead.';
    expect(forViewer(t, as({}))).toBe(t);
    expect(forViewer(t, as({ isTeamLead: true }))).toBe('Something went wrong. Try again. If it keeps happening, tell your Manager.');
    expect(forViewer('You cannot do this. Ask your Lead.', as({ isTeamLead: true }))).toBe('You cannot do this. Ask your Manager.');
  });
  it('End shift: a Lead keeps the tickets nobody takes', () => {
    expect(endShiftText(2)).toBe('2 open tickets will move to the next holder or your Lead');
    expect(endShiftText(2, true)).toBe('2 open tickets will move to the next holder, or stay with you as the Lead');
  });
});
