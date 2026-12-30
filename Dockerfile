# syntax=docker/dockerfile:1

FROM oven/bun:1.4.5 AS builder
WORKDIR /app

# Install dependencies using the sole authoritative lockfile
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

# Copy application source and build the production SPA bundle
COPY tsconfig.json vite.config.ts index.html ./
COPY public ./public
COPY src ./src
COPY server ./server
COPY server.ts ./
RUN bun run build

# ---------------------------------------------------------------------------
# Runtime stage (single unified Railway service: SPA + API + MCP + Workers)
# ---------------------------------------------------------------------------
FROM oven/bun:1.4.5 AS runner
WORKDIR /app

ENV NODE_ENV=production \
    API_ONLY=false \
    PORT=3000

COPY --from=builder --chown=bun:bun /app/package.json ./package.json
COPY --from=builder --chown=bun:bun /app/bun.lock ./bun.lock
COPY --from=builder --chown=bun:bun /app/node_modules ./node_modules
COPY --from=builder --chown=bun:bun /app/dist ./dist
COPY --from=builder --chown=bun:bun /app/src ./src
COPY --from=builder --chown=bun:bun /app/server ./server
COPY --from=builder --chown=bun:bun /app/server.ts ./server.ts
COPY --chown=bun:bun supabase ./supabase

RUN mkdir -p /app/data /app/backups /app/storage_uploads \
  && chown -R bun:bun /app/data /app/backups /app/storage_uploads

USER bun

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD bun -e "const p = process.env.PORT || 3000; fetch('http://127.0.0.1:' + p + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1));"

CMD ["bun", "server.ts"]
