'use client';

import { useState } from 'react';
import { SheetProblems } from '@/components/sync/sheet-problems';
import { SyncPage } from '@/components/sync/sync-page';
import { SyncLog } from '@/components/work/sync-log';
import { Segmented } from '../parts';

type Part = 'sheet' | 'problems' | 'log';

/** The KAM sheet: this month's tab, the last sync and Sync now; the rows that did not import; the log of every sync. */
export function KamTab() {
  const [part, setPart] = useState<Part>('sheet');
  return (
    <div className="space-y-5">
      <Segmented
        label="KAM sheet"
        value={part}
        onChange={setPart}
        options={[
          { value: 'sheet', label: 'Month and sync' },
          { value: 'problems', label: 'Problems' },
          { value: 'log', label: 'Log' },
        ]}
      />
      {part === 'sheet' && <SyncPage />}
      {part === 'problems' && <SheetProblems />}
      {part === 'log' && <SyncLog />}
    </div>
  );
}
