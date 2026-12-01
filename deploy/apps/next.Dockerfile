# syntax=docker/dockerfile:1
# Any of the four Next.js apps, built from its own repo without changing it:
#   docker build -f next.Dockerfile --build-context app=<repo checkout> --secret id=env,src=<app>.env .
# The env file is mounted only while `next build` runs (NEXT_PUBLIC_* values are inlined into the bundle);
# it is never copied into an image layer. At runtime the same file comes in through env_file.
FROM node:24.22.3-alpine3.24@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5 AS build
WORKDIR /app
COPY --from=app . .
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
# standalone output (a self-contained server.js + traced node_modules) without editing the repo's config
RUN mv next.config.ts next.config.base.ts \
 && printf "import base from './next.config.base'\nexport default { ...base, output: 'standalone' as const }\n" > next.config.ts
ENV NEXT_TELEMETRY_DISABLED=1
# Version skew (rollout.sh runs the old and the new container side by side, and open tabs outlive a deploy):
# with a deployment id the client reloads on a mismatch instead of calling a Server Action the new build does
# not know ("Failed to find Server Action"). build.sh passes the app's commit. The env file adds
# NEXT_SERVER_ACTIONS_ENCRYPTION_KEY, so action ids stay the same across rebuilds of unchanged code.
ARG NEXT_DEPLOYMENT_ID
ENV NEXT_DEPLOYMENT_ID=$NEXT_DEPLOYMENT_ID
RUN --mount=type=secret,id=env,target=/app/.env.production \
    npm run build \
 && rm -f .next/standalone/.env* \
 && mkdir -p public

FROM oven/bun:1.4.2-alpine@sha256:d888c0ae6c86d7866ff10c5aafdd9077b36aee6455b33dd270fb93c0dd5cef6f AS bun
LABEL com.chakkrit.stack="next-bun-rust"
# sharp's libvips loads fontconfig, which logs "Cannot load default config file" at every start without one
ARG FONTS_CONF="<?xml version='1.0'?><fontconfig><dir>/usr/share/fonts</dir><cachedir>/tmp/fontconfig</cachedir></fontconfig>"
# Alpine's stable branch only takes security and bug fixes; apply them at build time so OpenSSL, zlib and
# musl do not wait for the next base image (owner, 2026-10-25, after the first image scan). Bump
# ALPINE_UPDATES when a scan reports a new Alpine fix: the cached upgrade layer otherwise keeps the old
# packages (2026-11-18: all five Next images still had zlib 1.3.2-r1 after 1.4-r0 shipped).
ARG ALPINE_UPDATES=2026-12-01
RUN echo "Alpine updates as of $ALPINE_UPDATES" && apk upgrade --no-cache \
 && mkdir -p /etc/fonts && printf '%s\n' "$FONTS_CONF" > /etc/fonts/fonts.conf
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build --chown=bun:bun /app/.next/standalone ./
COPY --from=build --chown=bun:bun /app/.next/static ./.next/static
COPY --from=build --chown=bun:bun /app/public ./public
# Docker seeds an empty named volume from this directory, including its ownership.
# Without it a newly mounted cache is root-owned and next/image fails with EACCES.
RUN mkdir -p .next/cache/images && chown -R bun:bun .next/cache
USER bun
EXPOSE 3000
CMD ["bun", "server.js"]

# Retain an explicit Node target for runtime comparisons and recovery.
FROM node:24.22.3-alpine3.24@sha256:116b800c3754b440ee0aa3ed2f20f5bf3d99a554bfd9adeea09ea8017f6e85f5 AS node
# sharp's libvips loads fontconfig, which logs "Cannot load default config file" at every start without one
ARG FONTS_CONF="<?xml version='1.0'?><fontconfig><dir>/usr/share/fonts</dir><cachedir>/tmp/fontconfig</cachedir></fontconfig>"
ARG ALPINE_UPDATES=2026-12-01
RUN echo "Alpine updates as of $ALPINE_UPDATES" && apk upgrade --no-cache \
 && mkdir -p /etc/fonts && printf '%s\n' "$FONTS_CONF" > /etc/fonts/fonts.conf
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
RUN mkdir -p .next/cache/images && chown -R node:node .next/cache
USER node
EXPOSE 3000
CMD ["node", "server.js"]
