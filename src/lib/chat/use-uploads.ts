'use client';

import { useCallback, useReducer, useRef, useState } from 'react';
import { prepareFiles } from '@/lib/files/prepare';
import { MAX_FILES, refusalFor, uploadChatFile, type UploadedFile } from './upload';

export type UploadItem = {
  localId: string;
  file: File;
  status: 'uploading' | 'done' | 'failed';
  progress: number;
  error?: string;
  result?: UploadedFile;
};

type Action =
  | { type: 'add'; items: UploadItem[] }
  | { type: 'progress'; localId: string; progress: number }
  | { type: 'done'; localId: string; result: UploadedFile }
  | { type: 'failed'; localId: string; error: string }
  | { type: 'restart'; localId: string }
  | { type: 'remove'; localId: string }
  | { type: 'clear' };

const reduce = (items: UploadItem[], a: Action): UploadItem[] => {
  switch (a.type) {
    case 'add':
      return [...items, ...a.items];
    case 'progress':
      return items.map((i) => (i.localId === a.localId ? { ...i, progress: a.progress } : i));
    case 'done':
      return items.map((i) => (i.localId === a.localId ? { ...i, status: 'done', progress: 100, result: a.result, error: undefined } : i));
    case 'failed':
      return items.map((i) => (i.localId === a.localId ? { ...i, status: 'failed', error: a.error } : i));
    case 'restart':
      return items.map((i) => (i.localId === a.localId ? { ...i, status: 'uploading', progress: 0, error: undefined } : i));
    case 'remove':
      return items.filter((i) => i.localId !== a.localId);
    case 'clear':
      return [];
  }
};

let counter = 0;

/**
 * The files being attached to the next message. Each one uploads on its own with progress; a
 * file that is too big or the wrong type is refused up front, with the reason, before any upload.
 */
export function useUploads() {
  const [items, dispatch] = useReducer(reduce, []);
  const controllers = useRef(new Map<string, AbortController>());
  const [refusals, setRefusals] = useState<string[]>([]);

  const start = useCallback((item: UploadItem) => {
    const controller = new AbortController();
    controllers.current.set(item.localId, controller);
    uploadChatFile(item.file, (progress) => dispatch({ type: 'progress', localId: item.localId, progress }), controller.signal)
      .then((result) => dispatch({ type: 'done', localId: item.localId, result }))
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return; // cancelled: the item was already removed
        dispatch({ type: 'failed', localId: item.localId, error: e instanceof Error ? e.message : 'The upload did not finish.' });
      })
      .finally(() => controllers.current.delete(item.localId));
  }, []);

  const add = useCallback(
    async (chosen: File[], alreadyHave = 0) => {
      const files = await prepareFiles(chosen);
      const problems: string[] = [];
      const accepted: UploadItem[] = [];
      for (const file of files) {
        const why = refusalFor(file);
        if (why) problems.push(why);
        else if (alreadyHave + accepted.length >= MAX_FILES) problems.push(`A message can have up to ${MAX_FILES} files.`);
        else accepted.push({ localId: `up-${++counter}`, file, status: 'uploading', progress: 0 });
      }
      setRefusals(problems);
      if (accepted.length === 0) return;
      dispatch({ type: 'add', items: accepted });
      accepted.forEach(start);
    },
    [start, setRefusals],
  );

  const cancel = useCallback((localId: string) => {
    controllers.current.get(localId)?.abort();
    dispatch({ type: 'remove', localId });
  }, []);

  const retry = useCallback(
    (item: UploadItem) => {
      dispatch({ type: 'restart', localId: item.localId });
      start({ ...item, status: 'uploading', progress: 0 });
    },
    [start],
  );

  const clear = useCallback(() => {
    controllers.current.forEach((c) => c.abort());
    controllers.current.clear();
    dispatch({ type: 'clear' });
    setRefusals([]);
  }, [setRefusals]);

  const ready = items.filter((i) => i.status === 'done' && i.result).map((i) => i.result as UploadedFile);
  const busy = items.some((i) => i.status === 'uploading');
  const failed = items.some((i) => i.status === 'failed');
  return { items, refusals, add, cancel, retry, clear, ready, busy, failed, dismissRefusals: () => setRefusals([]) };
}
