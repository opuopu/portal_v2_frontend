'use client';

import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { COUNTS_KEY } from '@/lib/work/v2';

/** ADR 0043: opening Meetings or Issues clears that menu count. Renders nothing. */
export function MarkSeen({ area }: { area: 'meetings' | 'issues' }) {
  const qc = useQueryClient();
  useEffect(() => {
    void api
      .request('/notifications/seen', { method: 'POST', body: { area } })
      .then(() => qc.invalidateQueries({ queryKey: COUNTS_KEY }))
      .catch(() => undefined);
  }, [area, qc]);
  return null;
}
