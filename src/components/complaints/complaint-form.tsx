'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/auth/field';
import { RichEditor } from '@/components/update-sheet/rich-editor';
import { SelectField } from '@/components/update-sheet/text-area';
import { uploadAttachment } from '@/lib/update-sheet/files';
import { plainText } from '@/lib/update-sheet/sanitize';
import { PRIORITIES } from '@/lib/ops/types';
import { MAX_UPLOAD_TEXT, UPLOAD_ACCEPT, prepareFiles } from '@/lib/files/prepare';

const MAX_CHARS = 2500;
const MAX_DOCS = 10;

const fieldErrors = (e: unknown): Record<string, string> => {
  const out: Record<string, string> = {};
  if (e instanceof ApiError) for (const s of e.errorSources) out[s.path.split('.').pop() ?? ''] = s.message;
  return out;
};

export function ComplaintForm() {
  const router = useRouter();
  const qc = useQueryClient();
  const [subject, setSubject] = useState('');
  const [priority, setPriority] = useState('');
  const [message, setMessage] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const length = plainText(message).length;

  const save = useMutation({
    mutationFn: async () => {
      const found: Record<string, string> = {};
      if (!subject.trim()) found.subject = 'Enter a subject';
      if (!priority) found.priority = 'Choose a priority';
      if (length === 0) found.message = 'Write your message';
      if (length > MAX_CHARS) found.message = `Message cannot exceed ${MAX_CHARS} characters`;
      if (files.length > MAX_DOCS) found.supportingDocs = `Attach at most ${MAX_DOCS} files`;
      if (Object.keys(found).length) throw Object.assign(new Error('invalid'), { found });
      const supportingDocs: string[] = [];
      for (const f of files) supportingDocs.push(await uploadAttachment(f, 'COMPLAINT_DOC'));
      return api.request('/complaints', { method: 'POST', body: { subject: subject.trim(), priority, message, supportingDocs } });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['complaints'] });
      router.push('/more/complaints');
    },
    onError: (e) => {
      const found = (e as { found?: Record<string, string> }).found;
      if (found) return setErrors(found);
      const fe = fieldErrors(e);
      setErrors(fe);
      setFormError(Object.keys(fe).length ? '' : e.message);
    },
  });

  return (
    <form
      className="max-w-2xl space-y-5 rounded-xl bg-paper p-5 shadow-card"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setErrors({});
        setFormError('');
        save.mutate();
      }}
    >
      <Field id="subject" label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} error={errors.subject} />
      <SelectField id="priority" label="Priority" value={priority} onChange={(e) => setPriority(e.target.value)} error={errors.priority}>
        <option value="">Choose a priority</option>
        {PRIORITIES.map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </SelectField>
      <RichEditor id="message" label="Message" initial="" onChange={setMessage} error={errors.message} hint={`${length} of ${MAX_CHARS} characters`} />
      <div className="space-y-1.5">
        <label htmlFor="docs" className="text-sm font-medium">
          Supporting documents (optional, up to {MAX_DOCS}, images or PDFs, {MAX_UPLOAD_TEXT} each)
        </label>
        <input
          id="docs"
          type="file"
          accept={UPLOAD_ACCEPT}
          multiple
          onChange={async (e) => {
            const input = e.target;
            const chosen = Array.from(input.files ?? []);
            const ready = await prepareFiles(chosen);
            // The input would still list files that were left out, so clear it then.
            if (ready.length !== chosen.length) input.value = '';
            setFiles(ready);
          }}
          aria-invalid={errors.supportingDocs ? true : undefined}
          aria-describedby={errors.supportingDocs ? 'docs-error' : undefined}
          className="block w-full text-sm file:mr-3 file:h-10 file:rounded-md file:border file:border-solid file:border-input file:bg-paper file:px-4 file:text-sm file:font-semibold file:text-ink"
        />
        {errors.supportingDocs && (
          <p id="docs-error" role="alert" className="text-sm text-late-text">
            {errors.supportingDocs}
          </p>
        )}
      </div>
      {formError && (
        <p role="alert" className="text-sm text-late-text">
          {formError}
        </p>
      )}
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Sending…' : 'Send complaint'}
        </Button>
        <Button asChild variant="ghost">
          <Link href="/more/complaints">Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
