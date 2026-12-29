import { describe, expect, it } from 'vitest';
import { profileLabel } from '../src/lib/flow/profile-label';

describe('profileLabel', () => {
  it('turns "_" into spaces and drops "fiverr" in any case', () => {
    expect(profileLabel('app_cake_fiverr')).toBe('app cake');
    expect(profileLabel('south_block_fiverr')).toBe('south block');
    expect(profileLabel('Fiverr_codecraft')).toBe('codecraft');
    expect(profileLabel('brand_studio')).toBe('brand studio');
    expect(profileLabel('  web__studio ')).toBe('web studio');
  });
  it('keeps a name that is only "fiverr", and gives nothing for no name', () => {
    expect(profileLabel('fiverr')).toBe('fiverr');
    expect(profileLabel('')).toBe('');
    expect(profileLabel(null)).toBe('');
  });
});
