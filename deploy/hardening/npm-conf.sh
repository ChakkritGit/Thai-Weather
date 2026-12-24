#!/bin/sh
# npm-http_top.conf and npm-server_proxy.conf, the settings NPM's nginx reads for all sites, and npm-http.conf, the sites
# that are kept in git and not in NPM's list. Run on the server:
#   npm-conf.sh test    try them on an nginx of its own (NPM's image, a network of its own, nothing in the live logs)
#   npm-conf.sh apply   the same, then put them in the live nginx; what it refuses is taken back
set -eu
cd "$(dirname "$0")"
NPM=nginx-proxy-manager
DIR=/data/nginx/custom
FILES="http_top server_proxy http"

try() {
  T=$(mktemp -d)
  N=npm-conf-test-$$
  trap 'docker rm -f $N $N-old $N-new >/dev/null 2>&1; docker network rm $N >/dev/null 2>&1; rm -r "$T"' EXIT
  for f in $FILES; do cp "npm-$f.conf" "$T"; done
  # stands in for the real certificate, which this container does not see
  mkdir "$T/ssl"
  openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=test -keyout "$T/ssl/privkey.pem" -out "$T/ssl/fullchain.pem" 2>/dev/null
  for v in old new; do
    cat > "$T/$v.conf" <<CONF
user root;
error_log /dev/stderr;
events {}
http { access_log /dev/stdout; server { listen 3000; location = /only-$v.js { return 200; } location /page { return 200; } location = /who { return 200 "\$http_x_forwarded_for \$http_host \$http_x_forwarded_proto"; } location / { return 404; } } }
CONF
  done
  cat > "$T/proxy.conf" <<'CONF'
user root;
error_log /dev/stderr;
events {}
http {
  resolver 127.0.0.11 valid=1s;
  set_real_ip_from 127.0.0.1;
  set_real_ip_from ::1;
  real_ip_header CF-Connecting-IP;
  log_format proxy '$remote_addr';
  access_log off;
  include /etc/nginx/conf.d/include/proxy-variables.conf;
  include /t/npm-http_top.conf;
  server {
    listen 80;
    listen [::]:80;
    location / { proxy_pass http://app:3000$request_uri; }
    include /t/npm-server_proxy.conf;
  }
  include /t/npm-http.conf;
}
CONF
  chmod -R a+rX "$T"
  image=$(docker inspect -f '{{.Config.Image}}' $NPM)
  docker network create $N >/dev/null
  run() { # <name> <config> [flags]
    name=$1 conf=$2; shift 2
    docker run -d --no-healthcheck --memory 128m --name "$name" --network $N "$@" -v "$T:/t:ro" -v "$T/ssl:/data/custom_ssl/npm-5:ro" \
      --tmpfs /data/logs --tmpfs /var/log/nginx --tmpfs /var/cache/nginx --entrypoint nginx "$image" -c "/t/$conf" -g 'daemon off;' >/dev/null
  }
  run $N-old old.conf --network-alias app --network-alias apps-kpi
  run $N-new new.conf --network-alias app --network-alias apps-kpi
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
  # the site of npm-http.conf: 100 pages at once and ten more a second, and 500 and fifty of what is asked for ahead
  kpi() { v=$1 path=$2; shift 2; codes -k --resolve kpi.chakkritton.com:443:127.0.0.1 -H "CF-Connecting-IP: 203.0.113.$v" "$@" "https://kpi.chakkritton.com$path"; }
  is "KPI Log, twenty pages in a hurry" "$(kpi 5 '/page?[1-20]'), $(kpi 5 '/page?[1-460]' -H 'Next-Router-Prefetch: 1')" "200 x20, 200 x460"
  is "KPI Log, 2000 asked for ahead" "$(kpi 10 '/page?[1-2000]' -H 'Next-Router-Segment-Prefetch: /_tree')" "200 x5??, 429 x14??"
  is "KPI Log, one visitor's 1000 pages" "$(kpi 6 '/page?[1-1000]')" "200 x1??, 429 x8??"
  is "KPI Log, its scripts" "$(kpi 7 '/_next/static/x?[1-1000]')" "404 x1000"
  is "KPI Log, a body of 12 MB" "$(head -c 12000000 /dev/zero > "$T/large"; kpi 8 /page --data-binary @/t/large)" "413 x1"
  is "KPI Log, the visitor it is told" "$(docker exec $N curl -sk --resolve kpi.chakkritton.com:443:127.0.0.1 -H 'CF-Connecting-IP: 203.0.113.9' -H 'X-Forwarded-For: 10.9.9.9' https://kpi.chakkritton.com/who)" "10.9.9.9, 203.0.113.9 kpi.chakkritton.com https"
  is "KPI Log without https" "$(codes -H 'Host: kpi.chakkritton.com' http://localhost/page)" "301 x1"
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
    for f in $FILES; do
      # the first time there is none yet; an empty file is taken back just as well
      live test -f "$DIR/$f.conf" || live touch "$DIR/$f.conf"
      live cp "$DIR/$f.conf" "$DIR/$f.before"
      docker exec -i $NPM tee "$DIR/$f.conf" < "npm-$f.conf" >/dev/null
    done
    # -t does not see what only the running nginx refuses, such as a limit that counts by something else under its old
    # name; the reload is then dropped without a word, and only this log has it
    LOG=/data/logs/fallback_error.log
    refused() { live grep -ac '\[emerg\]' $LOG || true; }
    seen=$(refused)
    if live nginx -t && live nginx -s reload && sleep 2 && [ "$(refused)" = "$seen" ]; then
      echo "the live nginx has the new settings"
    else
      live tail -n 1 $LOG >&2
      for f in $FILES; do live mv "$DIR/$f.before" "$DIR/$f.conf"; done
      echo "nginx refused the change; the settings are as before" >&2
      exit 1
    fi
    ;;
  *) echo "test or apply" >&2; exit 2 ;;
esac
