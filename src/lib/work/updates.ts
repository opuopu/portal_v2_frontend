import { useCallback, useEffect, useRef, useState } from 'react';
import { onWorkNotice } from '@/lib/realtime/work-notice';

/**
 * The "<n> projects updated · Refresh" bar: which OTHER projects changed since the lists were loaded.
 * It counts distinct projects, never messages, so repeats from the socket, a poll or a reconnect cannot
 * inflate it. The project open on the right updates live in its own pane and counts only when it was
 * closed or reopened (its row leaves or joins a tab on Refresh).
 */
export function useWorkUpdates(openProjectId: string | null): { count: number; clear: () => void } {
  const [ids, setIds] = useState<ReadonlySet<string>>(() => new Set());
  const open = useRef(openProjectId);
  useEffect(() => {
    open.current = openProjectId;
  }, [openProjectId]);
  useEffect(
    () =>
      onWorkNotice((projectId, counted, kind) => {
        if (!counted || !projectId) return;
        // The open project's messages show live in its pane; only a close or reopen moves its row in the list.
        if (projectId === open.current && kind !== 'changed') return;
        setIds((cur) => (cur.has(projectId) ? cur : new Set(cur).add(projectId)));
      }),
    [],
  );
  const clear = useCallback(() => setIds(new Set()), []);
  return { count: ids.size, clear };
}

/** "1 project updated", "3 projects updated". */
export const projectsUpdatedText = (n: number): string => `${n} ${n === 1 ? 'project' : 'projects'} updated`;
