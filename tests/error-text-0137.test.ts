import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/lib/api';
import { errorText } from '../src/lib/org/org';

describe('ADR 0137 · a refused field says why', () => {
  it('shows the field message, not "Validation Error"', () => {
    const msg = 'Use an official work email. Gmail, Yahoo, Outlook and other free mail are not allowed.';
    expect(errorText(new ApiError(400, 'Validation Error', [{ path: 'email', message: msg }]))).toBe(msg);
  });
  it('keeps the plain message for a 400 without a field, and for a 409', () => {
    expect(errorText(new ApiError(400, 'Bad request'))).toBe('Bad request');
    expect(errorText(new ApiError(409, 'That employee ID is taken'))).toBe('That employee ID is taken');
  });
});
