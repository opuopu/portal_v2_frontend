# syntax=docker/dockerfile:1
# Next.js standalone image. NEXT_PUBLIC_API_URL and NEXT_PUBLIC_CENTRIFUGO_WS_URL are inlined into
# the client bundle at build time, so they are required build arguments.

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

FROM node:22-alpine AS build
WORKDIR /app
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_CENTRIFUGO_WS_URL
# ADR 0114: optional; empty means the browser sends no errors to Sentry.
ARG NEXT_PUBLIC_SENTRY_DSN=
RUN if [ -z "$NEXT_PUBLIC_API_URL" ] || [ -z "$NEXT_PUBLIC_CENTRIFUGO_WS_URL" ]; then echo "ERROR: NEXT_PUBLIC_API_URL and NEXT_PUBLIC_CENTRIFUGO_WS_URL build args are required" >&2; exit 1; fi
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL \
    NEXT_PUBLIC_CENTRIFUGO_WS_URL=$NEXT_PUBLIC_CENTRIFUGO_WS_URL \
    NEXT_PUBLIC_SENTRY_DSN=$NEXT_PUBLIC_SENTRY_DSN \
    NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-alpine AS runner
# Links the ghcr.io package to this repo so GITHUB_TOKEN can push to it.
LABEL org.opencontainers.image.source="https://github.com/opuopu/portal_v2_frontend"
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
RUN addgroup -S -g 1001 nodejs && adduser -S -u 1001 -G nodejs nextjs
COPY --from=build --chown=nextjs:nodejs /app/public ./public
COPY --from=build --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=build --chown=nextjs:nodejs /app/.next/static ./.next/static
USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
