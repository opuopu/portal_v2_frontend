import { API_URL } from '@/lib/env';
import { createApiClient } from './client';

export { ApiError } from './client';
export type { ApiClient } from './client';

/** The app-wide client. Pages and hooks import this and nothing else to reach the backend. */
export const api = createApiClient({ baseUrl: API_URL });
