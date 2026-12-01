const URL_PATTERN = /(https?:\/\/[^\s<>"']+)/g;
const TRAILING = /[.,;:!?)\]}]+$/;

/**
 * Plain text with web addresses turned into links. The text goes into the page as text, never as
 * HTML, so nothing a person types can run as markup. Only http and https addresses become links.
 */
export function Linkified({ text }: { text: string }) {
  const parts = text.split(URL_PATTERN);
  return (
    <>
      {parts.map((part, i) => {
        if (i % 2 === 0) return part;
        const trail = part.match(TRAILING)?.[0] ?? '';
        const url = trail ? part.slice(0, -trail.length) : part;
        return (
          <span key={i}>
            <a href={url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 break-all">
              {url}
            </a>
            {trail}
          </span>
        );
      })}
    </>
  );
}
