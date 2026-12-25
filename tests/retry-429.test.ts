import { describe, expect, it } from 'vitest';
import { retryOnce } from '../src/app/providers';
import { ApiError } from '../src/lib/api/client';

describe('query retry (ADR 0119)', () => {
  it('retries a failed query once, but never a 429', () => {
    expect(retryOnce(0, new ApiError(500, 'boom'))).toBe(true);
    expect(retryOnce(1, new ApiError(500, 'boom'))).toBe(false);
    expect(retryOnce(0, new Error('network'))).toBe(true);
    expect(retryOnce(0, new ApiError(429, 'Too many requests. Try again in 20 seconds.'))).toBe(false);
  });
});
