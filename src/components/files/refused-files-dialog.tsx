'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { MAX_UPLOAD_TEXT, onRefusedFiles, sizeText, type Refused } from '@/lib/files/prepare';

/**
 * ADR 0113: the one popup for files the portal does not take, over 3 MB or not an image or PDF. It only explains;
 * Cancel closes it and nothing is uploaded. Mounted once in the portal layout.
 */
export function RefusedFilesDialog() {
  const [refused, setRefused] = useState<Refused[]>([]);
  useEffect(() => onRefusedFiles(setRefused), []);
  if (refused.length === 0) return null;
  const close = () => setRefused([]);
  const large = refused.filter((r) => r.reason === 'too-large');
  const wrong = refused.filter((r) => r.reason === 'wrong-type');
  const one = refused.length === 1;
  const title = wrong.length === 0 ? (one ? 'This file is too large' : 'These files are too large') : one ? 'This file can’t be attached' : 'Some files can’t be attached';
  return (
    <Dialog title={title} onClose={close}>
      <div className="space-y-4">
        <ul className="space-y-1 text-sm text-ink-2">
          {refused.map((r, i) => (
            <li key={`${r.name}-${i}`} className="break-all">
              {r.name}
              {r.reason === 'too-large' ? ` is ${sizeText(r.size)}.` : ' is not an image or a PDF.'}
            </li>
          ))}
        </ul>
        <p className="text-[15px]">
          {large.length > 0 && `The largest file we take is ${MAX_UPLOAD_TEXT}. `}
          {wrong.length > 0 && 'Only images and PDFs can be attached. '}
          Upload it to Google Drive and share the link here instead.
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button asChild>
            <a href="https://drive.google.com" target="_blank" rel="noopener noreferrer" onClick={close}>
              Open Google Drive
            </a>
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
