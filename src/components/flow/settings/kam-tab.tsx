'use client';

import { useState } from 'react';
import { SyncPage } from '@/components/sync/sync-page';
import { SyncLog } from '@/components/work/sync-log';
import { Segmented } from '../parts';

type Part = 'sheet' | 'log';

/** The KAM sheet: this month's tab, the last sync and the team names; the log of every sync. Sheet problems is not here: it lists the
 * rows of the full import, which no longer runs (ADR 0058), so it would always say that all is well. */
export function KamTab() {
  const [part, setPart] = useState<Part>('sheet');
  return (
    <div className="space-y-5">
      <Segmented
        label="KAM sheet"
        value={part}
        onChange={setPart}
        options={[
          { value: 'sheet', label: 'Month and teams' },
          { value: 'log', label: 'Log' },
        ]}
      />
      {part === 'sheet' && <SyncPage />}
      {part === 'log' && <SyncLog />}
    </div>
  );
}
