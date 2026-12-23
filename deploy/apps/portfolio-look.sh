#!/bin/sh
# Which look chakkritton.com has: the site on main (classic), or the desk in 3D (branch redesign-3d). Both run side by
# side on the same database and settings; NPM sends the domain to one of them (npm-hosts.py, PORTFOLIO_LOOK), so a switch
# takes a second, builds nothing and drops no request.
#
#   portfolio-look.sh build                        build the branch and start or update its container; visitors see nothing of it
#   portfolio-look.sh 3d [--until '<date time>']   show it, and go back by itself at that time (Bangkok)
#   portfolio-look.sh classic                      go back; the 3D container keeps running
#   portfolio-look.sh status
#
# After a push to the branch: `build` again (only main deploys by itself).
set -eu
cd "$(dirname "$0")"
BRANCH=redesign-3d
REPO=${REPOS:-/opt/apps/repos}/portfolio
TREE=/opt/apps/looks/portfolio-3d
ENVS=${ENVS:-/opt/apps/env}
NPM=nginx-proxy-manager
FILE=/data/nginx/custom/portfolio_look.conf
TIMER=portfolio-look-classic
export COMPOSE_PROFILES=look

conf() { # <service to show> <the other>
  cat <<EOF
# written by portfolio-look.sh
set \$server "$1";
set \$other_look "$2";
# a page opened before the switch still finds its scripts
location ^~ /_next/static/ {
  include conf.d/include/proxy.conf;
  proxy_intercept_errors on;
  error_page 404 = @other_look;
}
location @other_look {
  proxy_set_header Host \$host;
  proxy_pass http://\$other_look:3000\$request_uri;
}
EOF
}
write() { docker exec -i "$NPM" tee "$FILE" >/dev/null; }

show() {
  before=$(docker exec "$NPM" cat "$FILE" 2>/dev/null || true)
  conf "$1" "$2" | write
  if ! docker exec "$NPM" nginx -t; then
    printf '%s\n' "$before" | write
    echo "nginx refused the change; nothing was switched" >&2
    exit 1
  fi
  docker exec "$NPM" nginx -s reload
}

healthy() { [ "$(docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q "$1" | head -1)" 2>/dev/null)" = healthy ]; }

case "${1:?build, 3d, classic or status}" in
  build)
    exec 9>/run/apps-autodeploy.lock
    flock 9
    umask 022
    git -C "$REPO" fetch -q origin "+refs/heads/$BRANCH:refs/remotes/origin/$BRANCH"
    [ -e "$TREE/.git" ] || git -C "$REPO" worktree add -q --detach "$TREE" "origin/$BRANCH"
    git -C "$TREE" checkout -q --detach "origin/$BRANCH"
    commit=$(git -C "$TREE" rev-parse --short=12 HEAD)
    hosts=""
    for c in apps-db apps-dbgw apps-media; do
      ip=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' "$c" 2>/dev/null | awk '{print $1}')
      [ -n "$ip" ] && hosts="$hosts --add-host $c:$ip"
    done
    # shellcheck disable=SC2086 # $hosts is a list of flags
    docker buildx build --load -t apps-portfolio-3d:local -f next.Dockerfile --target bun --network host $hosts \
      --build-arg NEXT_DEPLOYMENT_ID="$commit" --build-context app="$TREE" --secret id=env,src="$ENVS/portfolio.env" .
    ../rollout.sh portfolio-3d
    echo "== the 3D look is $commit"
    ;;
  3d)
    healthy portfolio-3d || { echo "the 3D container is not healthy: portfolio-look.sh build" >&2; exit 1; }
    if [ "${2:-}" = --until ]; then
      systemd-analyze calendar "${3:?date and time} Asia/Bangkok" >/dev/null
      cat > "/etc/systemd/system/$TIMER.service" <<EOF
[Unit]
Description=The portfolio goes back to its look on main
[Service]
Type=oneshot
ExecStart=$PWD/portfolio-look.sh classic
EOF
      cat > "/etc/systemd/system/$TIMER.timer" <<EOF
[Unit]
Description=The portfolio goes back to its look on main
[Timer]
OnCalendar=$3 Asia/Bangkok
Persistent=true
[Install]
WantedBy=timers.target
EOF
      systemctl daemon-reload
      systemctl enable -q "$TIMER.timer"
      systemctl restart "$TIMER.timer"
    fi
    show apps-portfolio-3d apps-portfolio
    "$0" status
    ;;
  classic)
    healthy portfolio || { echo "the container of main is not healthy" >&2; exit 1; }
    show apps-portfolio apps-portfolio-3d
    systemctl disable -q --now "$TIMER.timer" 2>/dev/null || true
    "$0" status
    ;;
  status)
    docker exec "$NPM" cat "$FILE" 2>/dev/null | sed -n 's/^set \$server "\(.*\)";/shown: \1/p'
    systemctl list-timers "$TIMER.timer" --no-legend --no-pager 2>/dev/null | sed 's/^/back at: /'
    docker compose ps --format '{{.Name}} {{.Status}}' portfolio portfolio-3d
    ;;
  *) echo "build, 3d, classic or status" >&2; exit 2 ;;
esac
