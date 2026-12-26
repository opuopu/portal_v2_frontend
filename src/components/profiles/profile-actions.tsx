'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { errorText } from '@/lib/org/org';

type Named = { id: string; name: string };

/**
 * ADR 0048: inline rename. Enter saves, Esc cancels. The old name stays as an alias on the server, so KAM rows
 * that still use it keep matching. A clash, or (ADR 0122) a name the KAM sheet does not have yet, shows the server's
 * message under the box.
 */
export function RenameInline({ profile, onDone, onCancel }: { profile: Named; onDone: () => void; onCancel: () => void }) {
  const [value, setValue] = useState(profile.name);
  const save = useMutation({
    mutationFn: () => api.request(`/profiles/${profile.id}`, { method: 'PATCH', body: { name: value.trim() } }),
    onSuccess: onDone,
  });
  const submit = () => {
    if (!value.trim() || value.trim() === profile.name) return onCancel();
    save.mutate();
  };
  return (
    <span className="inline-flex flex-col gap-1">
      <Input
        aria-label={`New name for ${profile.name}`}
        className="h-8 w-56 text-sm"
        value={value}
        autoFocus
        disabled={save.isPending}
        placeholder="New profile name"
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            submit();
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            onCancel();
          }
        }}
        onBlur={() => !save.isPending && !save.isError && onCancel()}
      />
      {save.isError && (
        <span role="alert" className="text-sm text-late-text">
          {errorText(save.error)}
        </span>
      )}
    </span>
  );
}

export type DeleteResult = { id: string; name: string; hidden: boolean };

/**
 * ADR 0048, 0122: confirm, then delete. A profile that projects use is hidden instead. The server refuses while the
 * KAM sheet still has the name; its words show as they are.
 */
export function DeleteProfileDialog({ profile, onDone, onClose }: { profile: Named & { projectCount?: number }; onDone: (r: DeleteResult) => void; onClose: () => void }) {
  const del = useMutation({
    mutationFn: () => api.request<DeleteResult>(`/profiles/${profile.id}`, { method: 'DELETE' }),
    onSuccess: onDone,
  });
  const used = (profile.projectCount ?? 0) > 0;
  return (
    <Dialog title="Delete profile" onClose={onClose}>
      <div className="space-y-3">
        <p>{used ? `${profile.name} has projects, so it will be hidden and its projects keep it.` : `Delete ${profile.name}? This can't be undone.`}</p>
        {del.isError && (
          <p role="alert" className="text-sm text-late-text">
            {errorText(del.error)}
          </p>
        )}
        <div className="flex gap-2">
          <Button type="button" variant="destructive" disabled={del.isPending} onClick={() => del.mutate()}>
            {del.isPending ? 'Deleting…' : used ? 'Hide' : 'Delete'}
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Keep
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
