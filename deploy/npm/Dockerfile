# Nginx Proxy Manager, built on the VPS (deploy/docker-compose.build.yml): jc21's 2.17.1 image (2026-11-19, pinned
# by digest) plus the security fixes it does not ship yet. Drop each part once a jc21 release contains it.
# - 2.17.1's OpenResty 1.31.8.1 carries the backported fixes for the nginx HTTP/2 RCEs (CVE-2026-123633,
#   CVE-2026-123007; NginxProxyManager/docker-nginx-full 38654e07), so HTTP/2 is allowed again (it was forced off
#   from 2026-11-19 to 2026-12-03, HANDOFF "nginx HTTP/2 RCE"). Certbot's Python packages and most npm packages are
#   newer than the copies this file used to put in (qs, ip-address, undici, certifi).
# - Node 26.15.0, the security release of 2026-12-07 (the image has 26.13.1).
# - Debian's security updates, basic-ftp 6.2.1, mysql2 3.26.1 with the sql-escaper it needs (never loaded here: the
#   database is SQLite), and no npm CLI (unused at runtime; it bundles vulnerable tar, undici and brace-expansion):
#   image scans of 2026-10-25, 2026-12-03 and 2026-12-24, owner's requests.
# - No node-tar: 7.5.22 has 16 HIGH (2026-12-03 scan; most fixed only in 8.x) and only sqlite3's install
#   script (deps/extract.js) requires it, never the running API.
# - No compiler toolchain (gcc, g++, make, libc6-dev, linux-libc-dev): jc21 ships it so a DNS-challenge certbot
#   plugin can build C extensions at `pip install` time. Every certificate here uses webroot (HTTP-01), and the
#   kernel headers alone carried 128 HIGH + 2 CRITICAL in the 2026-12-08 scan, more after each Debian kernel
#   update. If a DNS plugin is ever needed, check it installs from wheels, or drop this purge.
FROM node:22.23.5-trixie-slim@sha256:68c76cfad89921b927eae28ba21407475e29d0ce450afcdbe70c1532db042b64 AS packages
# the published tarballs, unchanged; patch-node-modules.mjs puts them in place and checks their dependencies
WORKDIR /pkgs
RUN npm pack --silent basic-ftp@6.2.1 mysql2@3.26.1 sql-escaper@1.10.3 >/dev/null

FROM jc21/nginx-proxy-manager@sha256:04a9d0835560b9719ab577275f84fe1f713298a1c1e2bdefa034b87f10e062e1
# nodejs is held at the version named here: apt would otherwise take whatever NodeSource published last. Bump
# DEBIAN_UPDATES when a scan reports a new Debian fix, so the cached upgrade layer runs again.
ARG NODE_VERSION=26.15.0
ARG DEBIAN_UPDATES=2026-12-24
RUN echo "Debian updates as of $DEBIAN_UPDATES" && apt-mark hold nodejs >/dev/null \
 && DEBIAN_FRONTEND=noninteractive apt-get -y purge --auto-remove gcc g++ make cpp libc6-dev linux-libc-dev \
 && ! dpkg -l linux-libc-dev libc6-dev gcc g++ make 2>/dev/null | grep -q '^ii' \
 && apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get -y --allow-change-held-packages install nodejs=$NODE_VERSION-1nodesource1 \
 && apt-mark hold nodejs >/dev/null \
 && DEBIAN_FRONTEND=noninteractive apt-get -y upgrade \
 && apt-get clean && rm -rf /var/lib/apt/lists/* \
 && test "$(node --version)" = "v$NODE_VERSION"
COPY --from=packages /pkgs /tmp/pkgs
COPY patch-node-modules.mjs /tmp/
# the API runs `node index.js` (yarn only in development mode); node-gyp only built bcrypt/better-sqlite3
RUN node /tmp/patch-node-modules.mjs /tmp/pkgs \
 && rm -rf /tmp/pkgs /tmp/patch-node-modules.mjs /usr/lib/node_modules/npm /usr/bin/npm /usr/bin/npx \
    /app/node_modules/node-gyp /app/node_modules/.bin/node-gyp /app/node_modules/tar \
 && /opt/certbot/bin/pip check \
 && /opt/certbot/bin/certbot --version
