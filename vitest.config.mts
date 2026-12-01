import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // ADR 0052: existing tests run with chat on; tests/chat-off.test.tsx covers it off.
  test: { environment: 'jsdom', include: ['tests/**/*.test.{ts,tsx}'], env: { NEXT_PUBLIC_CHAT_ENABLED: 'true' } },
});
