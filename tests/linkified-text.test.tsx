import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { LinkifiedText } from '../src/components/ui/linkified-text';

afterEach(cleanup);

const show = (text: string) => {
  const { container } = render(
    <p>
      <LinkifiedText text={text} />
    </p>,
  );
  return { text: container.textContent, links: [...container.querySelectorAll('a')], container };
};
const hrefs = (text: string) => show(text).links.map((a) => a.getAttribute('href'));

describe('LinkifiedText', () => {
  it('links an address and keeps the text around it', () => {
    const r = show('See https://example.com/a?x=1&y=2 before\nFriday');
    expect(r.text).toBe('See https://example.com/a?x=1&y=2 before\nFriday');
    expect(r.links).toHaveLength(1);
    expect(r.links[0].getAttribute('href')).toBe('https://example.com/a?x=1&y=2');
    expect(r.links[0].getAttribute('target')).toBe('_blank');
    expect(r.links[0].getAttribute('rel')).toBe('noopener noreferrer');
    expect(r.links[0].querySelector('svg')).toBeTruthy();
  });

  it('links several addresses, http and https', () => {
    expect(hrefs('http://a.com and https://b.com/x, then HTTPS://C.com')).toEqual(['http://a.com', 'https://b.com/x', 'HTTPS://C.com']);
  });

  it('leaves trailing punctuation and unopened brackets outside the link', () => {
    const text = 'Go to https://a.com/page. Or https://b.com/?q=1!? (also https://c.com/x); done: https://d.com:';
    expect(hrefs(text)).toEqual(['https://a.com/page', 'https://b.com/?q=1', 'https://c.com/x', 'https://d.com']);
    expect(show(text).text).toBe(text);
    expect(hrefs('https://en.wikipedia.org/wiki/Ad_(media).')).toEqual(['https://en.wikipedia.org/wiki/Ad_(media)']);
  });

  it('links nothing without an http address, and never reads HTML', () => {
    for (const text of ['Just words', 'javascript:alert(1)', 'www.example.com', 'ftp://a.com', 'https:// alone', '<img src=x onerror=alert(1)>']) {
      const r = show(text);
      expect(r.links).toHaveLength(0);
      expect(r.text).toBe(text);
      expect(r.container.querySelector('img')).toBeNull();
      cleanup();
    }
    expect(hrefs('<a href="https://a.com">x</a>')).toEqual(['https://a.com']);
  });
});
