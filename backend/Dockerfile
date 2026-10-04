# Build from the repository root: docker build -f backend/Dockerfile .
FROM node:24.21.0-bookworm AS builder
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/package.json
COPY frontend/package.json ./frontend/package.json
RUN npm ci --workspace backend --no-audit --no-fund
COPY prisma ./prisma
RUN npm run prisma:generate --workspace backend
COPY backend/server.cjs backend/app.cjs ./backend/
COPY backend/lib ./backend/lib
COPY backend/routes ./backend/routes
COPY backend/guards ./backend/guards
COPY backend/middleware ./backend/middleware
COPY backend/services ./backend/services
COPY backend/config ./backend/config
COPY backend/utils ./backend/utils
COPY backend/scripts/service-billing.cjs ./backend/scripts/service-billing.cjs
COPY backend/scripts/check-migration-safety.cjs backend/scripts/migrate-deploy.cjs ./backend/scripts/

# Release-job target; Prisma CLI is intentionally retained here only.
FROM builder AS migration
ENV NODE_ENV=production
USER node
CMD ["node", "backend/scripts/migrate-deploy.cjs"]

FROM builder AS production-deps
# Prisma CLI is also an optional peer of @prisma/client; omit it from the app.
# The generated client and its native query engine remain required runtime files.
RUN npm prune --workspace backend --omit=dev --omit=optional --no-audit --no-fund

FROM node:24.21.0-bookworm-slim AS runner
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
COPY --from=production-deps /app/node_modules ./node_modules
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/backend/package.json /app/backend/server.cjs /app/backend/app.cjs ./backend/
COPY --from=builder /app/backend/lib ./backend/lib
COPY --from=builder /app/backend/routes ./backend/routes
COPY --from=builder /app/backend/guards ./backend/guards
COPY --from=builder /app/backend/middleware ./backend/middleware
COPY --from=builder /app/backend/services ./backend/services
COPY --from=builder /app/backend/config ./backend/config
COPY --from=builder /app/backend/utils ./backend/utils
COPY --from=builder /app/backend/scripts/service-billing.cjs ./backend/scripts/service-billing.cjs
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "backend/server.cjs"]
