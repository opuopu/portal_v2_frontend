import { describe, expect, it } from 'vitest';
import { FIRST_OPEN_PARAM, mergeSince, nextOpenParam, withParam } from '../src/lib/work/paging';

// T-195 / ADR 0041: merging changed rows and chaining the Open tab's two lists.

const r = (id: string, v = 0) => ({ id, v });

describe('mergeSince', () => {
  it('puts fresh rows first and drops their old copies from every page', () => {
    const pages = [[r('a'), r('b'), r('c')], [r('d'), r('e')]];
    const out = mergeSince(pages, [r('e', 1), r('x', 1)], []);
    expect(out).toEqual([[r('e', 1), r('x', 1), r('a'), r('b'), r('c')], [r('d')]]);
  });

  it('removes rows that changed and left the view, keeping the rest in order', () => {
    const out = mergeSince([[r('a'), r('b')], [r('c'), r('d')]], [], ['b', 'c', 'zzz']);
    expect(out).toEqual([[r('a')], [r('d')]]);
  });

  it('never duplicates a row', () => {
    const out = mergeSince([[r('a'), r('b')]], [r('b', 2), r('a', 2)], ['a', 'b']);
    expect(out.flat().map((x) => x.id)).toEqual(['b', 'a']);
    expect(out.flat()).toEqual([r('b', 2), r('a', 2)]);
  });

  it('with nothing loaded the fresh rows become page one', () => {
    expect(mergeSince([], [r('a')], [])).toEqual([[r('a')]]);
  });
});

describe('Open tab chaining', () => {
  it('pages the queue, then starts the open projects, then ends', () => {
    expect(FIRST_OPEN_PARAM).toEqual({ source: 'queue', cursor: null });
    expect(nextOpenParam({ source: 'queue', nextCursor: 'q2' })).toEqual({ source: 'queue', cursor: 'q2' });
    expect(nextOpenParam({ source: 'queue', nextCursor: null })).toEqual({ source: 'open', cursor: null });
    expect(nextOpenParam({ source: 'open', nextCursor: 'o2' })).toEqual({ source: 'open', cursor: 'o2' });
    expect(nextOpenParam({ source: 'open', nextCursor: null })).toBeUndefined();
  });
});

describe('withParam', () => {
  it('adds to a path with or without a query string, and skips empty values', () => {
    expect(withParam('/work/queue', 'cursor', 'a b')).toBe('/work/queue?cursor=a%20b');
    expect(withParam('/work/projects?tab=WIP', 'since', '2026-11-30T00:00:00.000Z')).toBe('/work/projects?tab=WIP&since=2026-11-30T00%3A00%3A00.000Z');
    expect(withParam('/work/queue', 'cursor', null)).toBe('/work/queue');
  });
});
