// The only place the API address is read. The frontend talks to the Express API and nothing else.
export const API_URL: string = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:5000/api/v1';

// The Centrifugo WebSocket address (browser). Connection tokens come from the backend, never from here.
export const WS_URL: string = process.env.NEXT_PUBLIC_CENTRIFUGO_WS_URL ?? 'ws://localhost:8000/connection/websocket';

// ADR 0052: chat is hidden unless this is "true". The live connection itself stays on for My Work and the bell.
export const CHAT_ENABLED: boolean = process.env.NEXT_PUBLIC_CHAT_ENABLED === 'true';
