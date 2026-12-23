'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/auth/field';
import { RichEditor } from './rich-editor';
import { SelectField, TextAreaField } from './text-area';
import { attachmentName, uploadAttachment } from '@/lib/update-sheet/files';
import { plainText } from '@/lib/update-sheet/sanitize';
import { UPDATE_TO, type Entry } from '@/lib/update-sheet/types';
import { UPLOAD_ACCEPT, prepareFiles } from '@/lib/files/prepare';

const MAX_CHARS = 2500;
export type Profile = { id: string; name: string };

/** Which field a server error belongs to, from the last part of its path. */
const fieldErrors = (e: unknown): Record<string, string> => {
  const out: Record<string, string> = {};
  if (e instanceof ApiError) for (const s of e.errorSources) out[s.path.split('.').pop() ?? ''] = s.message;
  return out;
};

export function EntryForm({ entry }: { entry?: Entry }) {
  const router = useRouter();
  const qc = useQueryClient();
  const profiles = useQuery({ queryKey: ['profiles'], queryFn: () => api.request<Profile[]>('/profiles') });

  const [profileId, setProfileId] = useState(entry?.profile.id ?? '');
  const [clientName, setClientName] = useState(entry?.clientName ?? '');
  const [orderNumber, setOrderNumber] = useState(entry?.orderNumber ?? '');
  const [updateTo, setUpdateTo] = useState<string>(entry?.updateTo ?? '');
  const [message, setMessage] = useState(entry?.message ?? '');
  const [opsComment, setOpsComment] = useState(entry?.opsComment ?? '');
  const [salesComment, setSalesComment] = useState(entry?.salesComment ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');

  const length = plainText(message).length;

  const save = useMutation({
    mutationFn: async () => {
      const found: Record<string, string> = {};
      if (!profileId) found.profileId = 'Choose a profile';
      if (!clientName.trim()) found.clientName = 'Enter the client name';
      if (!orderNumber.trim()) found.orderNumber = 'Enter the order number';
      if (!updateTo) found.updateTo = 'Choose where this update goes';
      if (length === 0) found.message = 'Write your message';
      if (length > MAX_CHARS) found.message = `Message cannot exceed ${MAX_CHARS} characters`;
      if (updateTo === 'DELIVERY' && !file && !entry?.attachments) found.attachments = 'Add an attachment for a delivery update';
      if (Object.keys(found).length) throw Object.assign(new Error('invalid'), { found });

      const attachments = file ? await uploadAttachment(file) : (entry?.attachments ?? undefined);
      const body = {
        profileId,
        clientName: clientName.trim(),
        orderNumber: orderNumber.trim(),
        updateTo,
        message,
        ...(attachments ? { attachments } : {}),
        ...(opsComment.trim() ? { opsComment: opsComment.trim() } : {}),
        ...(salesComment.trim() ? { salesComment: salesComment.trim() } : {}),
      };
      return api.request<Entry>(entry ? `/update-sheet/${entry.id}` : '/update-sheet', {
        method: entry ? 'PATCH' : 'POST',
        body,
      });
    },
    onSuccess: (saved) => {
      void qc.invalidateQueries({ queryKey: ['update-sheet'] });
      router.push(`/more/update-sheet/${saved.id}`);
    },
    onError: (e) => {
      const found = (e as { found?: Record<string, string> }).found;
      if (found) {
        setErrors(found);
        setFormError('');
        return;
      }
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
      <SelectField id="profile" label="Profile" value={profileId} onChange={(e) => setProfileId(e.target.value)} error={errors.profileId}>
        <option value="">{profiles.isLoading ? 'Loading profiles…' : 'Choose a profile'}</option>
        {entry && !profiles.data?.some((p) => p.id === entry.profile.id) && <option value={entry.profile.id}>{entry.profile.name}</option>}
        {(profiles.data ?? []).map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </SelectField>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="clientName" label="Client name" value={clientName} onChange={(e) => setClientName(e.target.value)} error={errors.clientName} />
        <Field id="orderNumber" label="Order number" value={orderNumber} onChange={(e) => setOrderNumber(e.target.value)} error={errors.orderNumber} />
      </div>
      <SelectField id="updateTo" label="Update to" value={updateTo} onChange={(e) => setUpdateTo(e.target.value)} error={errors.updateTo}>
        <option value="">Choose one</option>
        {UPDATE_TO.map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </SelectField>
      <RichEditor
        id="message"
        label="Message"
        initial={entry?.message ?? ''}
        onChange={setMessage}
        error={errors.message}
        hint={`${length} of ${MAX_CHARS} characters`}
      />
      <div className="space-y-1.5">
        <label htmlFor="attachment" className="text-sm font-medium">
          Attachment{updateTo === 'DELIVERY' ? ' (required for a delivery)' : ' (optional)'}
        </label>
        <input
          id="attachment"
          type="file"
          accept={UPLOAD_ACCEPT}
          onChange={async (e) => {
            const input = e.target;
            const chosen = input.files?.[0];
            if (!chosen) return setFile(null);
            const [ready] = await prepareFiles([chosen]);
            // The input would still show a file that was left out, so clear it then.
            if (!ready) input.value = '';
            setFile(ready ?? null);
          }}
          aria-invalid={errors.attachments ? true : undefined}
          aria-describedby={errors.attachments ? 'attachment-error' : undefined}
          className="block w-full text-sm file:mr-3 file:h-10 file:rounded-md file:border file:border-solid file:border-input file:bg-paper file:px-4 file:text-sm file:font-semibold file:text-ink"
        />
        {!file && entry?.attachments && <p className="text-sm text-muted-foreground">Current file: {attachmentName(entry.attachments)}. Choose another to replace it.</p>}
        {errors.attachments && (
          <p id="attachment-error" role="alert" className="text-sm text-late-text">
            {errors.attachments}
          </p>
        )}
      </div>
      <TextAreaField id="opsComment" label="Ops comment (optional)" value={opsComment} onChange={(e) => setOpsComment(e.target.value)} error={errors.opsComment} />
      <TextAreaField id="salesComment" label="Sales comment (optional)" value={salesComment} onChange={(e) => setSalesComment(e.target.value)} error={errors.salesComment} />
      {formError && (
        <p role="alert" className="text-sm text-late-text">
          {formError}
        </p>
      )}
      <div className="flex items-center gap-3">
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : entry ? 'Save changes' : 'Add entry'}
        </Button>
        <Button asChild variant="ghost">
          <Link href={entry ? `/more/update-sheet/${entry.id}` : '/more/update-sheet'}>Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
