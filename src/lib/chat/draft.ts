// A draft is a convenience kept in this browser only. If storage is blocked the chat still works.
const draftKey = (id: string) => `chat-draft:${id}`;

export const readDraft = (id: string): string => {
  try {
    return window.localStorage.getItem(draftKey(id)) ?? '';
  } catch {
    return '';
  }
};

export const writeDraft = (id: string, text: string) => {
  try {
    if (text) window.localStorage.setItem(draftKey(id), text);
    else window.localStorage.removeItem(draftKey(id));
  } catch {
    // Not saving the draft is fine.
  }
};
