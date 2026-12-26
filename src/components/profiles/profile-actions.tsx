'use client';

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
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
      {/* T-408: a refusal (not in the KAM sheet, name taken) shows as a popup; OK goes back to the box. */}
      {save.isError && (
        <Dialog title="Can't change the name yet" onClose={() => save.reset()}>
          <div className="space-y-3">
            <p role="alert">{errorText(save.error)}</p>
            <div className="flex gap-2">
              <Button type="button" onClick={() => save.reset()}>
                OK
              </Button>
              <Button type="button" variant="ghost" onClick={onCancel}>
                Cancel edit
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </span>
  );
}

export type DeleteResult = { id: string; name: string; hidden: boolean };
type DeleteCheck = { wipProjects: number; inKamSheet: boolean; reasons: string[] };

/**
 * ADR 0048, 0122: confirm, then delete. A profile that projects use is hidden instead. The server refuses while the
 * KAM sheet still has the name; its words show as they are.
 */
export function DeleteProfileDialog({ profile, onDone, onClose }: { profile: Named & { projectCount?: number }; onDone: (r: DeleteResult) => void; onClose: () => void }) {
  const del = useMutation({
    mutationFn: () => api.request<DeleteResult>(`/profiles/${profile.id}`, { method: 'DELETE' }),
    onSuccess: onDone,
  });
  // T-408: ask first why it can't go yet (WIP projects in the portal, still in the KAM sheet) and list every reason.
  const check = useQuery({
    queryKey: ['profile-delete-check', profile.id],
    queryFn: () => api.request<DeleteCheck>(`/profiles/${profile.id}/delete-check`),
    retry: false,
  });
  const blocked = (check.data?.reasons.length ?? 0) > 0;
  const used = (profile.projectCount ?? 0) > 0;
  if (check.isPending) {
    return (
      <Dialog title="Delete profile" onClose={onClose}>
        <p>Checking the portal and the KAM sheet…</p>
      </Dialog>
    );
  }
  if (check.isError || blocked) {
    return (
      <Dialog title={`Can't delete ${profile.name} yet`} onClose={onClose}>
        <div className="space-y-3">
          {check.isError ? (
            <p role="alert">{errorText(check.error)}</p>
          ) : (
            <ul role="alert" className="list-disc space-y-1 pl-5">
              {check.data!.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          )}
          <Button type="button" onClick={onClose}>
            OK
          </Button>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog title="Delete profile" onClose={onClose}>
      <div className="space-y-3">
        <p>{used ? `${profile.name} has delivered projects, so it will be hidden and its projects keep it.` : `Delete ${profile.name}? This can't be undone.`}</p>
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
