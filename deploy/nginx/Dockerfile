# The slim nginx that Dock (server stack) and symos-updates (apps stack) run, plus Alpine's security fixes:
# upstream rebuilds lag (1.30.8, 2026-11-24, still had OpenSSL 3.5.9 and BusyBox r31 when the 2026-12-03 scan
# reported CVE-2026-107494 and CVE-2026-140044). Bump ALPINE_UPDATES when a scan reports a new Alpine fix, so the
# cached upgrade layer runs again. Stable line, slim: core nginx only (auth_request, proxy).
FROM nginx:1.30.9-alpine3.24-slim@sha256:2192246648c6f5e77d39051cc572201eca0eb006a4bad0347eeab4768415b682
ARG ALPINE_UPDATES=2026-12-22
# Every package except nginx itself: a plain `apk upgrade` swaps nginx.org's package for Alpine's own nginx
# (different nginx.conf without conf.d, logs under /var/lib/nginx), and Dock's config then fails to load.
RUN echo "Alpine updates as of $ALPINE_UPDATES" && apk upgrade --no-cache $(apk info | grep -vx nginx) \
 && grep -q "include /etc/nginx/conf.d/\*.conf" /etc/nginx/nginx.conf
