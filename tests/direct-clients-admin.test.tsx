import { describe, expect, it } from 'vitest';

// ADR 0140: the Direct Clients admin screens.

import { fillTemplate } from '../src/components/direct-clients/shared';
import { phoneError, splitInternational } from '../src/lib/direct-clients/phone';

describe('phone numbers', () => {
  it('reads the country from + and 00, and checks the number', () => {
    expect(splitInternational('+44 7400 123456')).toEqual({ country: 'GB', number: '7400123456' });
    expect(splitInternational('008801712345678')).toEqual({ country: 'BD', number: '1712345678' });
    expect(splitInternational('01712345678')).toBeNull();
    expect(phoneError({ country: 'BD', number: '01712345678' })).toBe('');
    expect(phoneError({ country: 'BD', number: '12' })).toBe('This is not a valid number for Bangladesh');
  });
});

describe('templates', () => {
  it('fills named and numbered placeholders and marks empty ones', () => {
    const t = { id: 't', name: 'Welcome', language: 'en', category: 'UTILITY', variables: ['name', 'project'], body: 'Hi {{1}}, about {{project}}' };
    expect(fillTemplate(t, { name: 'David' })).toBe('Hi David, about [project]');
  });
});
