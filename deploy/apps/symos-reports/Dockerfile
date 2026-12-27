# Problem reports from symos.chakkritton.com (src/main.ts). Built by ../build.sh symos-reports
FROM oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production --ignore-scripts

FROM oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b
# The base image is older than Alpine's fixes; a new date takes those since
ARG ALPINE_UPDATES=2026-12-27
RUN echo "Alpine updates as of $ALPINE_UPDATES" && apk upgrade --no-cache
WORKDIR /app
COPY --from=deps /app/node_modules node_modules
COPY package.json ./
COPY src src
RUN rm src/*.test.ts && mkdir /data && chown bun:bun /data
USER bun
CMD ["bun", "src/main.ts", "public"]
