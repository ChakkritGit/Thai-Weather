#!/bin/sh
# npm-http_top.conf and npm-server_proxy.conf, the settings NPM's nginx reads for all sites. Run on the server:
#   npm-conf.sh test    try them on an nginx of its own (NPM's image, a network of its own, nothing in the live logs)
#   npm-conf.sh apply   the same, then put them in the live nginx; what it refuses is taken back
set -eu
cd "$(dirname "$0")"
NPM=nginx-proxy-manager
DIR=/data/nginx/custom

try() {
  T=$(mktemp -d)
  N=npm-conf-test-$$
  trap 'docker rm -f $N $N-old $N-new >/dev/null 2>&1; docker network rm $N >/dev/null 2>&1; rm -r "$T"' EXIT
  cp npm-http_top.conf npm-server_proxy.conf "$T"
  for v in old new; do
    cat > "$T/$v.conf" <<CONF
user root;
error_log /dev/stderr;
events {}
http { access_log /dev/stdout; server { listen 3000; location = /only-$v.js { return 200; } location /page { return 200; } location / { return 404; } } }
CONF
  done
  cat > "$T/proxy.conf" <<'CONF'
user root;
error_log /dev/stderr;
events {}
http {
  resolver 127.0.0.11 valid=1s;
  set_real_ip_from 127.0.0.1;
  real_ip_header CF-Connecting-IP;
  access_log off;
  include /t/npm-http_top.conf;
  server {
    listen 80;
    location / { proxy_pass http://app:3000$request_uri; }
    include /t/npm-server_proxy.conf;
  }
}
CONF
  chmod -R a+rX "$T"
  image=$(docker inspect -f '{{.Config.Image}}' $NPM)
  docker network create $N >/dev/null
  run() { # <name> <config> [flags]
    name=$1 conf=$2; shift 2
    docker run -d --no-healthcheck --memory 128m --name "$name" --network $N "$@" -v "$T:/t:ro" \
      --tmpfs /var/log/nginx --tmpfs /var/cache/nginx --entrypoint nginx "$image" -c "/t/$conf" -g 'daemon off;' >/dev/null
  }
  run $N-old old.conf --network-alias app
  run $N-new new.conf --network-alias app
  run $N proxy.conf
  sleep 2
  codes() { docker exec $N curl -s -o /dev/null -w '%{http_code}\n' "$@" | sort | uniq -c | awk '{printf "%s%s x%s", sep, $2, $1; sep = ", "}'; }
  asked() { docker logs "$1" 2>&1 | grep -c "$2" || true; }
  bad=0
  is() { # <what> <seen> <expected, a pattern of case>
    # shellcheck disable=SC2254 # a pattern on purpose
    case "$2" in $3) echo "ok    $1: $2" ;; *) echo "WRONG $1: $2 (expected $3)"; bad=1 ;; esac
  }
  is "a file only the old container has" "$(codes 'http://localhost/only-old.js?[1-100]')" "200 x100"
  is "a file only the new container has" "$(codes 'http://localhost/only-new.js?[1-100]')" "200 x100"
  is "a page neither has" "$(codes 'http://localhost/nowhere?[1-100]')" "404 x100"
  is "a POST neither has" "$(codes -X POST 'http://localhost/posted?[1-100]')" "404 x100"
  is "that POST, asked" "$(($(asked $N-old /posted) + $(asked $N-new /posted)))" 100
  site='Host: chakkritton.com'
  codes -H "$site" -H 'CF-Connecting-IP: 203.0.113.1' 'http://localhost/page?[1-2000]' > "$T/flood" &
  is "a second visitor during a flood" "$(codes -H "$site" -H 'CF-Connecting-IP: 203.0.113.2' 'http://localhost/page?[1-200]')" "200 x200"
  wait $!
  is "one visitor's 2000 pages at once" "$(cat "$T/flood")" "200 x5??, 429 x14??"
  is "one visitor's 2000 scripts" "$(codes -H "$site" -H 'CF-Connecting-IP: 203.0.113.3' 'http://localhost/_next/static/x?[1-2000]')" "404 x2000"
  is "a way round by .." "$(codes --path-as-is -H "$site" -H 'CF-Connecting-IP: 203.0.113.4' 'http://localhost/_next/static/../../page?[1-2000]')" "200 x5??, 429 x14??"
  is "another site, 2000 pages" "$(codes -H 'Host: docker.chakkritton.com' -H 'CF-Connecting-IP: 203.0.113.1' 'http://localhost/page?[1-2000]')" "200 x2000"
  docker rm -f $N-old >/dev/null
  sleep 2
  is "one container alone, a page it lacks" "$(codes 'http://localhost/gone?[1-100]')" "404 x100"
  is "that page, asked" "$(asked $N-new /gone)" 100
  return $bad
}

case "${1:?test or apply}" in
  test) try ;;
  apply)
    try || { echo "nothing was changed in the live nginx" >&2; exit 1; }
    live() { docker exec $NPM "$@"; }
    for f in http_top server_proxy; do
      live cp "$DIR/$f.conf" "$DIR/$f.before"
      docker exec -i $NPM tee "$DIR/$f.conf" < "npm-$f.conf" >/dev/null
    done
    if live nginx -t; then
      live nginx -s reload
    else
      for f in http_top server_proxy; do live mv "$DIR/$f.before" "$DIR/$f.conf"; done
      echo "nginx refused the change; the settings are as before" >&2
      exit 1
    fi
    ;;
  *) echo "test or apply" >&2; exit 2 ;;
esac
