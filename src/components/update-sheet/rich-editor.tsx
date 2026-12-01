'use client';

import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { sanitizeHtml } from '@/lib/update-sheet/sanitize';

const TOOLS: { label: string; cmd: string }[] = [
  { label: 'Bold', cmd: 'bold' },
  { label: 'Italic', cmd: 'italic' },
  { label: 'Bullet list', cmd: 'insertUnorderedList' },
];

/** A small rich text box: bold, italic, bullets. The server cleans the text again on save. */
export function RichEditor({
  id,
  label,
  initial,
  onChange,
  error,
  hint,
}: {
  id: string;
  label: string;
  initial: string;
  onChange: (html: string) => void;
  error?: string;
  hint?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.innerHTML = sanitizeHtml(initial);
    // Set once: the editor owns its content after that.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-1.5">
      <span id={`${id}-label`} className="block text-[13px] font-medium">
        {label}
      </span>
      <div className="flex gap-1" role="toolbar" aria-label="Formatting">
        {TOOLS.map((t) => (
          <Button
            key={t.cmd}
            type="button"
            variant="ghost"
            size="sm"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              ref.current?.focus();
              document.execCommand(t.cmd);
              onChange(ref.current?.innerHTML ?? '');
            }}
          >
            {t.label}
          </Button>
        ))}
      </div>
      <div
        id={id}
        ref={ref}
        role="textbox"
        aria-multiline="true"
        aria-labelledby={`${id}-label`}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        contentEditable
        suppressContentEditableWarning
        onInput={(e) => onChange((e.currentTarget as HTMLDivElement).innerHTML)}
        className="min-h-32 w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-ring aria-[invalid=true]:border-late-text [&_ul]:list-disc [&_ul]:pl-5"
      />
      {hint && <p className="text-[13px] text-muted-foreground">{hint}</p>}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-[13px] text-late-text">
          {error}
        </p>
      )}
    </div>
  );
}
