'use client';

import { useAccess, type Access, type Features } from './access';

// T-337: the server's feature switches (FEATURE_CLIENT_UPDATES, FEATURE_AI), read from GET /auth/me/access. Only
// used to hide parts of the screen; the server leaves the hidden features out of counts and jobs and refuses their
// routes itself.

/** Which hidden features are on. Off until the server says on, so nothing flashes in while access loads. */
export const featuresOf = (access: Access | undefined): Features => ({
  clientUpdates: access?.features?.clientUpdates === true,
  ai: access?.features?.ai === true,
  // T-338 / ADR 0072: FEATURE_DAILY_LOG, the Daily log type, Add log, No log today and the progress bars.
  dailyLog: access?.features?.dailyLog === true,
});

export function useFeatures(): Features {
  return featuresOf(useAccess().data);
}
