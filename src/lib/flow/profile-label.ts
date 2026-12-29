/**
 * How a profile name reads on screen, for showing only: "app_cake_fiverr" reads "app cake". Each "_" becomes a
 * space and the word "fiverr" (any letter case) is dropped. The stored name, the KAM sheet match and search are
 * untouched. A name with nothing left but "fiverr" is kept as it is.
 */
export const profileLabel = (name: string | null | undefined): string => {
  const raw = (name ?? '').trim();
  if (!raw) return '';
  const words = raw.split(/[_\s]+/).filter(Boolean);
  const kept = words.filter((w) => w.toLowerCase() !== 'fiverr');
  return (kept.length ? kept : words).join(' ');
};
