#!/bin/sh
# Which look chakkritton.com has: Gallery (the site on main) or Desk (the desk in 3D, branch redesign-3d). Both run side by
# side on the same database and settings; nginx (NPM) sends the domain to one of them, by a file that
# ../hardening/npm-server_proxy.conf includes, so a switch takes a second, builds nothing and drops no request.
#
#   portfolio-look.sh build                        build the branch and start or update its container; visitors see nothing of it
#   portfolio-look.sh desk [--until '<date time>'] show Desk until told otherwise, or go back by itself at that time (Bangkok)
#   portfolio-look.sh gallery                      show Gallery; Desk's container keeps running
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

conf() { # <container to show>
  cat <<EOF
# written by portfolio-look.sh; every proxy host reads this file, so it names the portfolio's own
if (\$host ~* "^(www\.)?chakkritton\.com\$") { set \$server "$1"; }
EOF
}
write() { docker exec -i "$NPM" tee "$FILE" >/dev/null; }

show() {
  before=$(docker exec "$NPM" cat "$FILE" 2>/dev/null || true)
  conf "$1" | write
  if ! docker exec "$NPM" nginx -t; then
    printf '%s\n' "$before" | write
    echo "nginx refused the change; nothing was switched" >&2
    exit 1
  fi
  docker exec "$NPM" nginx -s reload
}

healthy() { [ "$(docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q "$1" | head -1)" 2>/dev/null)" = healthy ]; }

case "${1:?build, desk, gallery or status}" in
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
    echo "== Desk is $commit"
    ;;
  desk)
    healthy portfolio-3d || { echo "the 3D container is not healthy: portfolio-look.sh build" >&2; exit 1; }
    if [ "${2:-}" = --until ]; then
      systemd-analyze calendar "${3:?date and time} Asia/Bangkok" >/dev/null
      cat > "/etc/systemd/system/$TIMER.service" <<EOF
[Unit]
Description=The portfolio goes back to its look on main
[Service]
Type=oneshot
ExecStart=$PWD/portfolio-look.sh gallery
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
    else
      systemctl disable -q --now "$TIMER.timer" 2>/dev/null || true
    fi
    show apps-portfolio-3d
    "$0" status
    ;;
  gallery)
    healthy portfolio || { echo "the container of main is not healthy" >&2; exit 1; }
    show apps-portfolio
    systemctl disable -q --now "$TIMER.timer" 2>/dev/null || true
    "$0" status
    ;;
  status)
    docker exec "$NPM" cat "$FILE" 2>/dev/null | sed -n 's/.*set \$server "\(.*\)";.*/\1/p' | sed 's/^apps-portfolio$/shown: Gallery/; s/^apps-portfolio-3d$/shown: Desk/'
    systemctl list-timers "$TIMER.timer" --no-legend --no-pager 2>/dev/null | sed 's/^/back at: /'
    docker compose ps --format '{{.Name}} {{.Status}}' portfolio portfolio-3d
    ;;
  *) echo "build, desk, gallery or status" >&2; exit 2 ;;
esac
