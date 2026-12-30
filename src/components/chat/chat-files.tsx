'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { FileViewer } from './file-viewer';
import type { ViewerFile } from '@/lib/chat/file-viewer';

type Entry = ViewerFile & { seq: number };
type Registry = {
  register: (file: Omit<Entry, 'seq'>) => () => void;
  open: (id: string, from: HTMLElement | null) => void;
};

const ChatFilesCtx = createContext<Registry | null>(null);

/** Sent order: by time, then the order the files were attached in a message. */
export const bySent = (a: Entry, b: Entry): number => a.sentAt.localeCompare(b.sentAt) || a.seq - b.seq || a.id.localeCompare(b.id);

/**
 * One chat's files. Each file tile shown in the chat registers itself, so pages of history loaded later
 * join the list; a click opens the viewer on that file with all of this chat's files in sent order.
 */
export function ChatFilesProvider({ children }: { children: ReactNode }) {
  const entries = useRef(new Map<string, Entry>());
  // First-seen order per file, kept when a tile re-registers (e.g. once its preview link loads).
  const seen = useRef(new Map<string, number>());
  const [viewing, setViewing] = useState<{ files: ViewerFile[]; id: string; from: HTMLElement | null } | null>(null);

  const register = useCallback((file: Omit<Entry, 'seq'>) => {
    if (!seen.current.has(file.id)) seen.current.set(file.id, seen.current.size);
    entries.current.set(file.id, { ...file, seq: seen.current.get(file.id)! });
    return () => {
      if (entries.current.get(file.id)?.getUrl === file.getUrl) entries.current.delete(file.id);
    };
  }, []);
  const open = useCallback((id: string, from: HTMLElement | null) => {
    const files = [...entries.current.values()].sort(bySent);
    if (files.some((f) => f.id === id)) setViewing({ files, id, from });
  }, []);
  const value = useMemo(() => ({ register, open }), [register, open]);

  return (
    <ChatFilesCtx.Provider value={value}>
      {children}
      {viewing && <FileViewer files={viewing.files} startId={viewing.id} returnFocus={viewing.from} onClose={() => setViewing(null)} />}
    </ChatFilesCtx.Provider>
  );
}

/**
 * Adds a file tile to this chat's list. Returns the click handler that opens the viewer, or null outside
 * a chat (or when `file` is null), where the caller keeps its old behaviour.
 */
export function useChatFile(file: Omit<ViewerFile, 'getUrl'> | null, getUrl: () => Promise<string>): ((from: HTMLElement | null) => void) | null {
  const ctx = useContext(ChatFilesCtx);
  const id = file?.id;
  const name = file?.name;
  const mimeType = file?.mimeType;
  const size = file?.size;
  const sender = file?.sender;
  const sentAt = file?.sentAt;
  const thumbUrl = file?.thumbUrl;
  const urlRef = useRef(getUrl);
  useEffect(() => {
    urlRef.current = getUrl;
  });
  const stableGetUrl = useCallback(() => urlRef.current(), []);

  useEffect(() => {
    if (!ctx || id === undefined) return;
    return ctx.register({ id, name: name ?? '', mimeType: mimeType ?? '', size: size ?? 0, sender: sender ?? '', sentAt: sentAt ?? '', thumbUrl, getUrl: stableGetUrl });
  }, [ctx, id, name, mimeType, size, sender, sentAt, thumbUrl, stableGetUrl]);

  const openIt = useCallback((from: HTMLElement | null) => ctx && id !== undefined && ctx.open(id, from), [ctx, id]);
  return ctx && file ? openIt : null;
}
