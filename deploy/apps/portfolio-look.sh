#!/bin/sh
# Which look chakkritton.com has: Desk (the desk in 3D, branch main) or Gallery (the earlier one, branch gallery). Both run
# side by side on the same database and settings; nginx (NPM) sends the domain to one of them, by a file that
# ../hardening/npm-server_proxy.conf includes, so a switch takes a second, builds nothing and drops no request.
#
#   portfolio-look.sh desk      show Desk
#   portfolio-look.sh gallery   show Gallery
#   portfolio-look.sh status
#   portfolio-look.sh build     after a push to the branch gallery: build it and start or update its container
#
# main deploys by itself (autodeploy.sh), whichever look is shown.
set -eu
cd "$(dirname "$0")"
BRANCH=gallery
REPO=${REPOS:-/opt/apps/repos}/portfolio
TREE=/opt/apps/looks/portfolio-gallery
ENVS=${ENVS:-/opt/apps/env}
NPM=nginx-proxy-manager
FILE=/data/nginx/custom/portfolio_look.conf
export COMPOSE_PROFILES=look

conf() { # <container to show>
  cat <<CONF
# written by portfolio-look.sh; every proxy host reads this file, so it names the portfolio's own
if (\$host ~* "^(www\.)?chakkritton\.com\$") { set \$server "$1"; }
CONF
}
write() { docker exec -i "$NPM" tee "$FILE" >/dev/null; }

show() { # <service>, whose containers answer to apps-<service>
  docker compose ps --format '{{.Health}}' "$1" | grep -qx healthy || { echo "$1 is not healthy; nothing was switched" >&2; exit 1; }
  before=$(docker exec "$NPM" cat "$FILE" 2>/dev/null || true)
  conf "apps-$1" | write
  if ! docker exec "$NPM" nginx -t; then
    printf '%s\n' "$before" | write
    echo "nginx refused the change; nothing was switched" >&2
    exit 1
  fi
  docker exec "$NPM" nginx -s reload
  "$0" status
}

case "${1:?desk, gallery, status or build}" in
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
    docker buildx build --load -t apps-portfolio-gallery:local -f next.Dockerfile --target bun --network host $hosts \
      --build-arg NEXT_DEPLOYMENT_ID="$commit" --build-context app="$TREE" --secret id=env,src="$ENVS/portfolio.env" .
    ../rollout.sh portfolio-gallery
    echo "== Gallery is $commit"
    ;;
  desk) show portfolio ;;
  gallery) show portfolio-gallery ;;
  status)
    docker exec "$NPM" cat "$FILE" 2>/dev/null | sed -n 's/.*set \$server "\(.*\)";.*/shown: \1/p' | sed 's/apps-portfolio$/Desk/; s/apps-portfolio-gallery$/Gallery/'
    docker compose ps --format '{{.Name}} {{.Status}}' portfolio portfolio-gallery
    ;;
  *) echo "desk, gallery, status or build" >&2; exit 2 ;;
esac
