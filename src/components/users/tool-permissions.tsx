'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { SHOW_ANNOUNCEMENTS } from '@/lib/ops/types';
import { errorText } from '@/lib/org/org';
import { cn } from '@/lib/utils';

export const TOOLS = [
  { key: 'UPDATE_SHEET_CREATE', label: 'Create Update Sheet entries' },
  { key: 'UPDATE_SHEET_TL_CHECK', label: 'Mark entries as TL checked' },
  { key: 'UPDATE_SHEET_DONE', label: 'Mark entries as Done' },
  { key: 'ISSUE_CREATE', label: 'Create issues' },
  { key: 'ISSUE_UPDATE', label: 'Update issues' },
  { key: 'ANNOUNCEMENT_CREATE', label: 'Post announcements' },
] as const;

type Grant = { permission: string; grantedAt: string };

/** One switch per tool. No grant means not allowed. Each switch saves on click. */
export function ToolPermissions({ userId, name }: { userId: string; name: string }) {
  const queryClient = useQueryClient();
  const key = ['tool-permissions', userId];
  const grants = useQuery({ queryKey: key, queryFn: () => api.request<Grant[]>(`/tool-permissions/${userId}`) });
  const on = new Set((grants.data ?? []).map((g) => g.permission));

  const toggle = useMutation({
    mutationFn: ({ permission, grant }: { permission: string; grant: boolean }) =>
      api.request(`/tool-permissions/${userId}/${permission}`, { method: grant ? 'PUT' : 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });

  if (grants.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (grants.isError) {
    return (
      <p role="alert" className="text-sm text-late-text">
        {errorText(grants.error)}
      </p>
    );
  }

  return (
    <div className="space-y-2 rounded-xl bg-paper p-4 shadow-card">
      <ul className="space-y-1">
        {TOOLS.filter((t) => SHOW_ANNOUNCEMENTS || t.key !== 'ANNOUNCEMENT_CREATE').map((t) => {
          const checked = on.has(t.key);
          return (
            <li key={t.key} className="flex items-center justify-between gap-3">
              <span id={`${userId}-${t.key}`} className="text-sm">
                {t.label}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={checked}
                aria-labelledby={`${userId}-${t.key}`}
                aria-describedby={undefined}
                title={`${checked ? 'Turn off' : 'Turn on'} for ${name}`}
                disabled={toggle.isPending}
                onClick={() => toggle.mutate({ permission: t.key, grant: !checked })}
                className={cn(
                  'relative h-6 w-11 shrink-0 rounded-full transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50',
                  checked ? 'bg-brand' : 'bg-ink-3',
                )}
              >
                <span
                  className={cn(
                    'absolute top-0.5 h-5 w-5 rounded-full bg-paper transition-all duration-150',
                    checked ? 'left-[22px]' : 'left-0.5',
                  )}
                />
              </button>
            </li>
          );
        })}
      </ul>
      {toggle.isError && (
        <p role="alert" className="text-sm text-late-text">
          {errorText(toggle.error)}
        </p>
      )}
    </div>
  );
}
