# Nginx Proxy Manager, built on the VPS (deploy/docker-compose.build.yml): jc21's 2.16.0 image (pinned by
# digest) plus the security fixes it does not ship yet. Drop each part once a jc21 release contains it.
# - Node 22.23.5: the image ships 22.23.2, missing the Oct 21 and Nov 11, 2026 security fixes (CVE-2026-111497
#   Brotli RCE, TLS hostname bypasses, HTTP/2 and TLS memory disclosure), and the admin API runs on it.
#   22.23.5 went in before the 14-day rule (owner, 2026-11-18).
# - Debian's security updates, newer copies of vulnerable npm packages in the API's tree and of certbot's
#   Python packages, and no npm CLI (unused at runtime): the 2026-10-25 image scan, owner's request.
#   soupsieve 4.0.0 (2026-11-03; CVE-2026-126190/126191, HIGH): before the 14-day rule (owner, 2026-11-18).
# - No node-tar: 7.5.22 has 16 HIGH (2026-12-03 scan; most fixed only in 8.x) and only sqlite3's install
#   script (deps/extract.js) requires it, never the running API.
# - HTTP/2 off on every host: CVE-2026-123633 and CVE-2026-123007 (2026-11-18) let an unauthenticated client run code
#   through nginx's HTTP/2 up to 1.31.8, and the image's OpenResty is 1.31.1.1. The listen template never renders
#   `http2 on`, so a host saved in the admin UI stays off; the live configs were switched the same way on 2026-11-19
#   (owner's go; the hosts that had it: /root/npm-http2-on-20261119-0001.txt). Cloudflare reaches the origin over
#   HTTP/1.1 then. Drop once OpenResty carries nginx 1.30.7/1.31.9 or later (HANDOFF, "nginx HTTP/2 RCE").
FROM node:22.23.5-trixie-slim@sha256:68c76cfad89921b927eae28ba21407475e29d0ce450afcdbe70c1532db042b64 AS node

# the published tarballs, unchanged; patch-node-modules.mjs puts them in place and checks their dependencies
FROM node AS packages
WORKDIR /pkgs
RUN npm pack --silent proxy-addr@2.0.8 body-parser@2.4.0 qs@6.16.1 fast-uri@3.1.9 ip-address@10.7.4 \
    brace-expansion@5.0.12 undici@8.12.2 basic-ftp@6.2.1 >/dev/null

FROM jc21/nginx-proxy-manager@sha256:4393e642e233e5efd5adeb7f10918d4aaea71c9ed875b94190273fc8e87f9594
# nodejs is held: NodeSource's package would replace the patched binary copied below. Bump DEBIAN_UPDATES when
# a scan reports a new Debian fix, so the cached upgrade layer runs again.
ARG DEBIAN_UPDATES=2026-12-01
RUN echo "Debian updates as of $DEBIAN_UPDATES" && apt-mark hold nodejs >/dev/null \
 && apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get -y upgrade \
 && apt-get clean && rm -rf /var/lib/apt/lists/*
COPY --from=node /usr/local/bin/node /usr/bin/node
RUN node -e 'const [a,b,c]=process.versions.node.split(".").map(Number); if (a!==22||b<23||(b===23&&c<5)) process.exit(1)'
COPY --from=packages /pkgs /tmp/pkgs
COPY patch-node-modules.mjs /tmp/
# the API runs `node index.js` (yarn only in development mode); node-gyp only built bcrypt/better-sqlite3
RUN node /tmp/patch-node-modules.mjs /tmp/pkgs \
 && rm -rf /tmp/pkgs /tmp/patch-node-modules.mjs /usr/lib/node_modules/npm /usr/bin/npm /usr/bin/npx \
    /app/node_modules/node-gyp /app/node_modules/.bin/node-gyp /app/node_modules/tar \
 && /opt/certbot/bin/pip install --no-cache-dir --disable-pip-version-check \
    certifi==2026.10.19 cryptography==50.0.2 pyopenssl==26.4.0 filelock==4.2.1 setuptools==84.1.0 \
    soupsieve==4.0.0 \
 && /opt/certbot/bin/pip check \
 && /opt/certbot/bin/certbot --version
# HTTP/2 off (see the top): `http2 off` whatever a host's HTTP/2 switch says
RUN sed -i 's/{% if http2_support == 1 or http2_support == true %}/{% if false %}/' /app/templates/_listen.conf \
 && grep -q '{% if false %}' /app/templates/_listen.conf
