# The slim nginx that Dock (server stack) and symos-updates (apps stack) run, plus Alpine's security fixes:
# upstream rebuilds lag (1.30.8, 2026-11-24, still had OpenSSL 3.5.9 and BusyBox r31 when the 2026-12-03 scan
# reported CVE-2026-107494 and CVE-2026-140044). Bump ALPINE_UPDATES when a scan reports a new Alpine fix, so the
# cached upgrade layer runs again. Stable line, slim: core nginx only (auth_request, proxy).
FROM nginx:1.30.8-alpine3.24-slim@sha256:e9eaa7298465eab06d618c51556fdcf3fb5061f9ff40bd28ee898fbd7ee7f900
ARG ALPINE_UPDATES=2026-12-03
# Every package except nginx itself: a plain `apk upgrade` swaps nginx.org's package for Alpine's own nginx
# (different nginx.conf without conf.d, logs under /var/lib/nginx), and Dock's config then fails to load.
RUN echo "Alpine updates as of $ALPINE_UPDATES" && apk upgrade --no-cache $(apk info | grep -vx nginx) \
 && apk info -v nginx | grep -qx nginx-1.30.8-r1 && test -d /etc/nginx/conf.d
