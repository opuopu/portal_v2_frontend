'use client';

import { useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { FileUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { api } from '@/lib/api';
import { errorText } from '@/lib/org/org';

// ADR 0122: add profiles from a CSV. The browser reads the file; the server checks it first (dry run), then adds.

export const MAX_CSV_ROWS = 500;
export const CSV_HEADER = 'profile_name,sales_team,kam_names';
export const CSV_SAMPLE = `${CSV_HEADER}\nApp Cake Fiverr,Alpha,app_cake|appcake fiverr\nBright Studio,Beta,\n`;

export type CsvRow = { profileName: string; salesTeam: string; kamNames: string[] };
export type ImportResult = {
  dryRun: boolean;
  add: { row: number; name: string; team: string | null }[];
  teamChanges: { row: number; name: string; fromTeam: string | null; toTeam: string }[];
  skipped: { row: number; name: string; reason: string }[];
};

/** Splits CSV text into cells. Quotes may hold commas, line breaks and "" for a quote. */
export function parseCsvCells(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      out.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    out.push(row);
  }
  return out.filter((r) => r.some((x) => x.trim()));
}

/** The file's rows. A first line naming the columns sets their order; otherwise profile_name, sales_team, kam_names. */
export function parseProfileCsv(text: string): CsvRow[] {
  const cells = parseCsvCells(text);
  if (cells.length === 0) return [];
  const head = cells[0].map((h) => h.trim().toLowerCase());
  const hasHeader = head.includes('profile_name');
  const col = (name: string, dflt: number) => (hasHeader ? head.indexOf(name) : dflt);
  const [pn, st, kn] = [col('profile_name', 0), col('sales_team', 1), col('kam_names', 2)];
  return (hasHeader ? cells.slice(1) : cells).map((r) => ({
    profileName: (r[pn] ?? '').trim(),
    salesTeam: st >= 0 ? (r[st] ?? '').trim() : '',
    kamNames:
      kn >= 0
        ? (r[kn] ?? '')
            .split('|')
            .map((x) => x.trim())
            .filter(Boolean)
        : [],
  }));
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** One line: what Add would do. */
export function readyText(r: Pick<ImportResult, 'add' | 'teamChanges'>): string {
  const parts = [`${plural(r.add.length, 'profile')} ready to add`];
  if (r.teamChanges.length) parts.push(`${r.teamChanges.length} will change team`);
  return parts.join(', ');
}

function downloadFormat() {
  const url = URL.createObjectURL(new Blob([CSV_SAMPLE], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'profiles-format.csv';
  a.click();
  URL.revokeObjectURL(url);
}

export function ProfileCsvDialog({ onDone, onClose }: { onDone: (text: string) => void; onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<CsvRow[]>([]);
  const [problem, setProblem] = useState('');
  const [over, setOver] = useState(false);
  const send = (dryRun: boolean, list: CsvRow[]) => api.request<ImportResult>('/profiles/import', { method: 'POST', body: { rows: list, dryRun } });
  const check = useMutation({ mutationFn: (list: CsvRow[]) => send(true, list) });
  const add = useMutation({
    mutationFn: () => send(false, rows),
    onSuccess: (r) => onDone([`Added ${plural(r.add.length, 'profile')}`, r.teamChanges.length ? `${r.teamChanges.length} changed team` : ''].filter(Boolean).join(', ') + '.'),
  });

  const take = async (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    setProblem('');
    check.reset();
    add.reset();
    const list = parseProfileCsv(await file.text());
    setRows(list);
    if (list.length === 0) return setProblem('This file has no rows.');
    if (list.length > MAX_CSV_ROWS) return setProblem(`Up to ${MAX_CSV_ROWS} rows at a time. This file has ${list.length}.`);
    check.mutate(list);
  };

  const result = check.data;
  const ready = !!result && result.add.length + result.teamChanges.length > 0;
  const failed = check.isError ? errorText(check.error) : add.isError ? errorText(add.error) : problem;

  return (
    <Dialog title="Upload CSV" subtitle="Columns: profile_name, sales_team, kam_names (split other names with |)" onClose={onClose}>
      <div className="space-y-4">
        <div
          onDragOver={(e) => (e.preventDefault(), setOver(true))}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            void take(e.dataTransfer.files[0]);
          }}
          className={`flex flex-col items-center gap-2 rounded-xl border border-dashed px-4 py-6 text-center text-sm ${over ? 'border-brand bg-brand-soft' : 'border-line bg-surface-2'}`}
        >
          <FileUp aria-hidden className="h-6 w-6 text-ink-2" />
          <p className="text-ink">{fileName || 'Drop a CSV file here'}</p>
          <Button type="button" size="sm" variant="outline" onClick={() => input.current?.click()}>
            Choose file
          </Button>
          <input
            ref={input}
            type="file"
            accept=".csv,text/csv"
            aria-label="CSV file"
            className="sr-only"
            onChange={(e) => {
              void take(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
        <button type="button" className="text-sm text-link underline-offset-4 hover:underline" onClick={downloadFormat}>
          Download format
        </button>

        {check.isPending && <p className="text-sm text-ink-2">Checking…</p>}
        {result && (
          <div className="space-y-2">
            <p role="status" className="text-sm font-medium text-ink">
              {readyText(result)}
            </p>
            {result.skipped.length > 0 && (
              <div>
                <p className="mb-1 text-xs text-ink-2">Skipped {plural(result.skipped.length, 'row')}</p>
                <ul aria-label="Skipped rows" className="max-h-40 divide-y divide-line overflow-y-auto rounded-lg border border-line text-sm">
                  {result.skipped.map((s) => (
                    <li key={s.row} className="flex justify-between gap-3 px-3 py-1.5">
                      <span className="truncate text-ink">
                        Row {s.row}
                        {s.name ? `: ${s.name}` : ''}
                      </span>
                      <span className="shrink-0 text-ink-2">{s.reason}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
        {failed && (
          <p role="alert" className="text-sm text-late-text">
            {failed}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={!ready || add.isPending} onClick={() => add.mutate()}>
            {add.isPending ? 'Adding…' : 'Add'}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
