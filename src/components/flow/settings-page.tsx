'use client';

import { Suspense, useCallback, useEffect, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AiSettings } from '@/components/ai/ai-settings';
import { WhatsappTab } from '@/components/direct-clients/whatsapp-tab';
import { ShiftTimes } from '@/components/settings/shift-times';
import { DesignationsAdmin } from '@/components/team/designations-admin';
import { useFeatures } from '@/lib/auth/features';
import { homePath, useFlowRole } from '@/lib/flow/role';
import { PageLoading } from './admin/states';
import { Box, PageHead, Segmented, Tabs, type Choice } from './parts';
import { DirtyContext, LEAVE_TEXT } from './settings/dirty';
import { KamTab } from './settings/kam-tab';
import { PeopleTab } from './settings/people-tab';
import { TypesTab } from './settings/types-tab';
import { UnitsTab } from './settings/units-tab';
import { WordsTab } from './settings/words-tab';

export type SettingsTab = 'people' | 'lines' | 'teams' | 'designations' | 'types' | 'words' | 'sheet' | 'shifts' | 'whatsapp' | 'ai';
export const SETTINGS_TABS: Choice<SettingsTab>[] = [
  { value: 'people', label: 'People' },
  { value: 'lines', label: 'Service lines' },
  { value: 'teams', label: 'Teams' },
  { value: 'designations', label: 'Designations' },
  { value: 'types', label: 'Project types' },
  { value: 'words', label: 'Restricted words' },
  { value: 'sheet', label: 'KAM sheet' },
  { value: 'shifts', label: 'Shifts' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'ai', label: 'AI' },
];
const isTab = (v: string | null): v is SettingsTab => SETTINGS_TABS.some((t) => t.value === v);

function Settings() {
  const router = useRouter();
  const tab = useSearchParams()?.get('tab') ?? null;
  // ADR 0141: the AI switch and daily cap, only while FEATURE_AI is on (the /ai routes answer 403 otherwise).
  const { ai } = useFeatures();
  const tabs = ai ? SETTINGS_TABS : SETTINGS_TABS.filter((t) => t.value !== 'ai');
  const current: SettingsTab = isTab(tab) && (ai || tab !== 'ai') ? tab : 'people';
  const sideParam = useSearchParams()?.get('side');
  const side = sideParam === 'sales' ? 'SALES' : sideParam === 'bdt' ? 'BDT' : 'OPERATION';
  const dirty = useRef(new Set<string>());
  const setDirty = useCallback((key: string, on: boolean) => void (on ? dirty.current.add(key) : dirty.current.delete(key)), []);

  // Closing or reloading the page with unsaved edits asks first.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current.size === 0) return;
      e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const open = (t: SettingsTab) => {
    if (t === current) return;
    if (dirty.current.size > 0 && !window.confirm(LEAVE_TEXT)) return;
    dirty.current.clear();
    router.replace(`/settings?tab=${t}`);
  };
  return (
    <DirtyContext.Provider value={setDirty}>
      <PageHead title="Settings" />
      <Tabs label="Settings" options={tabs} value={current} onChange={open} />
      {current === 'people' && <PeopleTab />}
      {current === 'lines' && <UnitsTab kind="lines" />}
      {current === 'teams' && (
        <>
          <div className="mb-4">
            <Segmented
              label="Whose teams"
              value={side === 'SALES' ? 'sales' : side === 'BDT' ? 'bdt' : 'operation'}
              onChange={(v) => router.replace(`/settings?tab=teams&side=${v}`)}
              options={[
                { value: 'operation', label: 'Operation' },
                { value: 'sales', label: 'Sales' },
                { value: 'bdt', label: 'BDT' },
              ]}
            />
          </div>
          <UnitsTab key={side} kind="teams" side={side} />
        </>
      )}
      {current === 'designations' && (
        <Box title="Designations">
          <p className="mb-4 text-sm text-ink-2">The job titles offered in Add member.</p>
          <DesignationsAdmin />
        </Box>
      )}
      {current === 'types' && <TypesTab />}
      {current === 'words' && <WordsTab />}
      {current === 'sheet' && <KamTab />}
      {current === 'shifts' && <ShiftTimes />}
      {current === 'whatsapp' && <WhatsappTab />}
      {current === 'ai' && (
        <div className="max-w-2xl">
          <AiSettings />
        </div>
      )}
    </DirtyContext.Provider>
  );
}

/** /settings: Super Admin only. Anyone else goes to their own home. The tab is in the address. */
export function SettingsPage() {
  const { role, loading } = useFlowRole();
  const router = useRouter();
  const allowed = role === 'SUPER_ADMIN';
  useEffect(() => {
    if (!loading && !allowed) router.replace(homePath(role));
  }, [loading, allowed, role, router]);
  if (loading || !allowed) return <PageLoading />;
  return (
    <Suspense fallback={<PageLoading />}>
      <Settings />
    </Suspense>
  );
}
