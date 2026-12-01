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
 * that still use it keep matching. A clash (409) shows the server's message under the box.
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
        className="h-8 w-56 text-[13px]"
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
        <span role="alert" className="text-[13px] text-late-text">
          {errorText(save.error)}
        </span>
      )}
    </span>
  );
}

/** ADR 0048: confirm, then delete. A refusal (projects or updates still use it) shows the server's words as they are. */
export function DeleteProfileDialog({ profile, onDone, onClose }: { profile: Named; onDone: () => void; onClose: () => void }) {
  const del = useMutation({
    mutationFn: () => api.request(`/profiles/${profile.id}`, { method: 'DELETE' }),
    onSuccess: onDone,
  });
  return (
    <Dialog title="Delete profile" onClose={onClose}>
      <div className="space-y-3">
        <p>Delete {profile.name}? This can&apos;t be undone.</p>
        {del.isError && (
          <p role="alert" className="text-[13px] text-late-text">
            {errorText(del.error)}
          </p>
        )}
        <div className="flex gap-2">
          <Button type="button" variant="destructive" disabled={del.isPending} onClick={() => del.mutate()}>
            {del.isPending ? 'Deleting…' : 'Delete'}
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Keep
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
