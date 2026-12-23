#!/bin/sh
# A branch of the portfolio in a container of its own, beside the live site and apart from it. It had a domain on
# 2026-12-23 only (the owner: nothing of it should turn up on Google); look at it from the Mac through a tunnel:
#   ssh -N -L 3571:<the container's address, from docker inspect>:3000 vps
#   ./preview.sh <branch>     build the branch and run it (again after every push to it)
#   ./preview.sh --remove     take the container, its image, its checkout and its database away
# It has a database of its own with a copy of what is published (no drafts, no Spotify token), made anew each time
# beside the one in use, and a role that can open no other. No health check: a broken preview must not turn the status page
# red. Take it away when the test is over: it uses the server's memory.
set -eu
cd "$(dirname "$0")"
REPO=${REPOS:-/opt/apps/repos}/portfolio
ENVS=${ENVS:-/opt/apps/env}
TREE=/opt/apps/preview/portfolio
NAME=portfolio-preview
sql() { docker exec -i apps-db psql -qX -v ON_ERROR_STOP=1 -U postgres "$@"; }
drop() { for d in "$@"; do sql -c "set client_min_messages = warning" -c "drop database if exists $d with (force)" -c "drop role if exists $d"; done; }

if [ "${1:?branch, or --remove}" = --remove ]; then
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker rmi "apps-$NAME:local" >/dev/null 2>&1 || true
  git -C "$REPO" worktree remove --force "$TREE" 2>/dev/null || true
  drop portfolio_preview portfolio_preview_a portfolio_preview_b
  rm -f "$ENVS/$NAME.env"
  echo "preview removed"
  exit 0
fi

# never beside an app's own deploy
exec 9>/run/apps-autodeploy.lock
flock 9
umask 022
git -C "$REPO" fetch -q origin "+refs/heads/$1:refs/remotes/origin/$1"
[ -e "$TREE/.git" ] || git -C "$REPO" worktree add -q --detach "$TREE" "origin/$1"
git -C "$TREE" reset -q --hard "origin/$1"
commit=$(git -C "$TREE" rev-parse --short=12 HEAD)

echo "== database"
DB=portfolio_preview_a OLD=portfolio_preview_b
if grep -q "/$DB\$" "$ENVS/$NAME.env" 2>/dev/null; then DB=portfolio_preview_b OLD=portfolio_preview_a; fi
pass=$(openssl rand -hex 24)
drop "$DB"
sql -c "create role $DB login" -c "create database $DB owner $DB"
printf "alter role %s password '%s';\n" "$DB" "$pass" | sql
sql -c "revoke connect on database $DB from public"
docker exec apps-db pg_dump -U postgres --no-owner --no-privileges --exclude-table-data='"Setting"' portfolio | sql -d "$DB" -o /dev/null
docker exec apps-db psql -qXU postgres -d portfolio -c "copy (select * from \"Setting\" where key like 'home.%' or key like 'site.%') to stdout" | sql -d "$DB" -c 'copy "Setting" from stdin'
sql -d "$DB" <<SQL
delete from "Post" where status <> 'PUBLISHED';
delete from "Project" where status <> 'PUBLISHED';
-- shows the music button; what plays comes from the live site (npm-hosts.py)
insert into "Setting" select (jsonb_populate_record(s, '{"key": "spotify.account", "value": {"client": "preview", "refresh": "preview"}}')).* from "Setting" s limit 1;
do \$\$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop execute format('alter table public.%I owner to $DB', t); end loop;
end \$\$;
grant all on schema public to $DB;
SQL

echo "== environment"
umask 077
{
  grep -E '^(MEDIA_INTERNAL_URL|NEXT_PUBLIC_MEDIA_URL|NEXT_PUBLIC_SITE_URL)=' "$ENVS/portfolio.env"
  echo "AUTH_SECRET=$(openssl rand -hex 32)"
  echo "AUTH_TRUST_HOST=true"
  echo "AUTH_URL=http://localhost:3571"
  echo "DATABASE_URL=postgresql://$DB:$pass@apps-db:5432/$DB"
  echo "DIRECT_URL=postgresql://$DB:$pass@apps-db:5432/$DB"
} > "$ENVS/$NAME.env.next"
umask 022

echo "== build $commit"
hosts=""
for c in apps-db apps-media; do
  ip=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' "$c" | awk '{print $1}')
  hosts="$hosts --add-host $c:$ip"
done
# shellcheck disable=SC2086 # $hosts is a list of flags
docker buildx build --load -t "apps-$NAME:local" -f next.Dockerfile --target bun --network host $hosts \
  --build-arg NEXT_DEPLOYMENT_ID="$commit" --build-context app="$TREE" --secret id=env,src="$ENVS/$NAME.env.next" .

echo "== run"
mv "$ENVS/$NAME.env.next" "$ENVS/$NAME.env"
docker rm -f "$NAME" >/dev/null 2>&1 || true
docker create --name "$NAME" --restart unless-stopped --init --no-healthcheck \
  --security-opt no-new-privileges:true --cap-drop ALL --pids-limit 256 --memory 512m \
  --env-file "$ENVS/$NAME.env" --network proxy "apps-$NAME:local" >/dev/null
docker network connect apps-internal "$NAME"
docker start "$NAME" >/dev/null
drop "$OLD" portfolio_preview
echo "== preview runs $commit"
