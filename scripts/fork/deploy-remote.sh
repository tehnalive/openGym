#!/bin/sh
# The half of deploy.mjs that runs on the server, sent over ssh: sh -s -- <phase> <dir> <id> <profiles> [more].
# It prints no secret and nothing from a diary. A backup of everything it replaces is made before it is replaced.
set -eu
# The connection may go away in the middle: what was started here still runs to its end, or to its way back.
trap '' HUP INT PIPE
phase=$1 dir=$2 id=$3 profiles=$4 more=${5:-}
next=$dir-next backups=$HOME/backups P=opengym-telegram
S=; [ "$(id -u)" = 0 ] || S='sudo -n'
say() { printf '   %s\n' "$*" 2>/dev/null || :; }
die() { say "$*"; exit 1; }
# The owner's own files beside the sources: never overwritten, never deleted.
KEEP='--exclude=/data --exclude=/.env --exclude=/.secrets --exclude=/coach-auth --exclude=/compose.admin.yml --exclude=*.bak*'
dc() {
  set -- "$@"
  files="-f $dir/compose.telegram.yml"; ! $S test -f "$dir/compose.admin.yml" || files="$files -f $dir/compose.admin.yml"
  # shellcheck disable=SC2086
  $S docker compose --project-directory "$dir" $files $(echo "$profiles" | tr ',' '\n' | sed 's/^/--profile /' | tr '\n' ' ') "$@"
}
env_of() { $S sed -n "s/^$1=//p" "$dir/.env" | tail -1 | tr -d "\"'\r"; }
masked() { sed -E 's/[0-9]{8,10}:[A-Za-z0-9_-]{30,}/…/g'; }
healthy() {
  for _ in $(seq 1 45); do
    bad=0; n=0
    for c in $(dc ps -aq); do n=$((n + 1)); [ "$($S docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$c")" = healthy ] || bad=1; done
    [ "$n" -gt 0 ] && [ "$bad" = 0 ] && return 0
    sleep 2
  done
  return 1
}
# Starts what the tags name now. Compose does not notice a new image of a service that has no `image:` line (the bot), so
# our three are made anew by name; the tunnel stays up.
start() {
  # shellcheck disable=SC2046
  dc up -d --no-build --force-recreate $(dc config --services | grep -xE 'api|web|bot') >/dev/null 2>&1 && dc up -d --no-build >/dev/null 2>&1
}
# Puts the images and the sources of a backup back and starts them. The data stays unless asked for.
put_back() {
  from=$1 u=$dir/data.bak-unpack
  # The data is unpacked beside first of all, so a full disk stops this before anything is changed.
  if [ "$more" = with-data ]; then
    $S rm -rf "$u"; $S mkdir "$u"
    $S tar -C "$u" -xzf "$from/data.tar.gz" data || { $S rm -rf "$u"; die 'Данные из копии не распаковались. Ничего не менял.'; }
  fi
  for i in api:local web:local bot:latest; do $S docker tag "$P-${i%%:*}:before-${from##*zhimolost-}" "$P-$i"; done
  # Only a whole set of sources may be laid over the folder: rsync deletes there what the set does not have.
  t=$(mktemp -d /var/tmp/zhimolost.XXXXXX)
  # shellcheck disable=SC2086
  if $S tar -C "$t" -xzf "$from/sources.tar.gz"; then $S rsync -a --delete $KEEP --exclude=/catalogue/media "$t/" "$dir/"; else say 'Исходники из копии не распаковались. Образы прежние.'; fi
  $S rm -rf "$t"
  if [ "$more" = with-data ]; then
    dc stop api >/dev/null 2>&1
    aside=$dir/data.bak-$(date +%Y%m%d-%H%M%S); $S mv "$dir/data" "$aside"; $S mv "$u/data" "$dir/data"; $S rmdir "$u"
    say "Данные тоже прежние. Те, что были до этого, лежат в $aside"
  fi
  start
}

case $phase in
open)
  $S test -f "$dir/compose.telegram.yml" || die "В папке $dir нет проекта."
  if $S test -e "$next/data" || $S test -e "$next/.env"; then die "$next это не папка сборки, не трогаю."; fi
  $S rm -rf "$next"; $S mkdir -p "$next/catalogue"
  # A rehearsal that was killed leaves its copy of the diaries behind.
  $S find /var/tmp -maxdepth 1 -name 'zhimolost.*' -mmin +60 -exec rm -rf {} + 2>/dev/null || :
  ;;

media)
  # The same listing git keeps (a hash per file), so nothing is compared by date or size.
  have=$($S docker run --rm --network none -v "$dir/catalogue/media:/m:ro" --entrypoint node $P-api:local -e '
    const fs = require("fs"), c = require("crypto"), out = []
    const walk = d => { for (const e of fs.readdirSync("/m/" + d, { withFileTypes: true })) { const p = d + e.name; if (e.isDirectory()) walk(p + "/"); else { const b = fs.readFileSync("/m/" + p); out.push(c.createHash("sha1").update("blob " + b.length + "\0").update(b).digest("hex") + " " + p) } } }
    walk(""); console.log(c.createHash("sha256").update(out.sort().join("\n")).digest("hex"))' 2>/dev/null || true)
  [ "$have" = "$more" ] || exit 3
  $S cp -a "$dir/catalogue/media" "$next/catalogue/media"
  ;;

build)
  $S docker build --pull -q -t $P-api:$id --target default "$next/api" >/dev/null; say 'Сервер'
  $S docker build --pull -q -t $P-bot:$id "$next/integration" >/dev/null; say 'Бот'
  $S docker build --pull -q -t $P-web:$id --build-arg "APP_BUILD=telegram-$id" -f "$next/web/Dockerfile" "$next" >/dev/null; say 'Приложение'
  ;;

rehearse)
  t=$(mktemp -d /var/tmp/zhimolost.XXXXXX)
  done_with() { $S docker rm -f zh-rehearsal >/dev/null 2>&1 || true; $S docker network rm zh-rehearsal >/dev/null 2>&1 || true; $S rm -rf "$t"; }
  trap done_with EXIT
  $S cp -a "$dir/data" "$t/before"; $S cp -a "$dir/data" "$t/data"
  $S docker network rm zh-rehearsal >/dev/null 2>&1 || true
  $S docker network create --internal zh-rehearsal >/dev/null
  # The new version on a copy, then the one that runs now on what the new one wrote: that says whether going back is safe.
  for image in $id local; do
    $S docker rm -f zh-rehearsal >/dev/null 2>&1 || true
    $S docker run -d --name zh-rehearsal --network zh-rehearsal -v "$t/data:/data" -v "$t/before:/before:ro" -e PORT=3000 -e DATA_DIR=/data \
      -e "RP_ID=$(env_of APP_HOST)" -e "ORIGIN=$(env_of APP_ORIGIN)" -e TRUST_PROXY=1 -e INVITE_ONLY=0 -e COACH_DISABLED=1 -e MEDIA_UPLOADS=0 \
      -e TELEGRAM_ONLY=1 -e TELEGRAM_BOT_TOKEN=123456789:synthetic_rehearsal_token_not_real $P-api:$image >/dev/null
    for _ in $(seq 1 20); do $S docker exec zh-rehearsal wget -q --spider http://127.0.0.1:3000/api/health 2>/dev/null && break; sleep 1; done
    if [ "$image" = "$id" ]; then
      $S cat "$next/scripts/fork/rehearse.cjs" | $S docker exec -i zh-rehearsal node - || { $S docker logs zh-rehearsal 2>&1 | tail -15 | masked; exit 1; }
    elif $S cat "$next/scripts/fork/rehearse.cjs" | $S docker exec -i zh-rehearsal node - >/dev/null; then
      say 'Прежняя версия читает эти данные: откат возможен без восстановления копии.'
    else
      say 'ВНИМАНИЕ: прежняя версия не читает данные новой. Откат только с --with-data.'
    fi
  done
  echo "$id" | $S tee "$next/.ready" >/dev/null
  ;;

ready)
  $S test -f "$next/.ready" && echo "READY $($S cat "$next/.ready") $(env_of APP_ORIGIN)"
  ;;

switch)
  b=$backups/zhimolost-$id
  [ ! -e "$b" ] || die "Эта версия уже выкладывалась ($b)."
  # The folder of the backups may belong to root, as the one of a nightly backup does.
  $S mkdir -p "$b"; $S chown "$(id -u):$(id -g)" "$b"; chmod 700 "$b"
  # Whatever stops this half-way ends here: the version that was running runs again, and its copy gets a name that
  # --back does not look at, so the same commit can be tried once more.
  moved=
  undo() {
    trap - EXIT; set +e
    if [ -n "$moved" ]; then put_back "$b"; else dc up -d --no-build >/dev/null 2>&1; fi
    if healthy; then say 'Прежняя версия работает.'; else say 'Прежняя тоже не отвечает, смотрите журнал на сервере.'; fi
    kept=$backups/failed-$id-$(date +%H%M%S); $S mv "$b" "$kept"; say "Копия, снятая перед этой попыткой: $kept"
    exit 1
  }
  trap undo EXIT
  for i in api:local web:local bot:latest; do $S docker tag "$P-$i" "$P-${i%%:*}:before-$id"; done
  # shellcheck disable=SC2086
  $S tar -C "$dir" --exclude=./data --exclude='./data.bak*' --exclude=./.env --exclude=./.secrets --exclude=./catalogue/media -czf "$b/sources.tar.gz" .
  t0=$(date +%s)
  dc stop api >/dev/null 2>&1   # it writes its last changes as it stops, so the copy below has everything
  $S tar -C "$dir" -czf "$b/data.tar.gz" data .env compose.telegram.yml $($S test -d "$dir/.secrets" && echo .secrets)
  $S gzip -t "$b/data.tar.gz" "$b/sources.tar.gz"; $S chown "$(id -u):$(id -g)" "$b"/*; chmod 600 "$b"/*
  say "Копия данных и прежней версии: $b"
  moved=1
  # shellcheck disable=SC2086
  $S rsync -a --delete $KEEP --exclude=/.ready "$next/" "$dir/"
  for i in api:local web:local bot:latest; do $S docker tag "$P-${i%%:*}:$id" "$P-$i"; done
  if start && healthy; then
    trap - EXIT
    say "Новая версия поднялась за $(($(date +%s) - t0)) с."
    $S rm -rf "$next"
    # The images of this switch and of one more stay for the way back, the other ones of ours go.
    for i in api web bot; do for tag in 'before-20' '20'; do
      $S docker image ls --format '{{.Tag}}' "$P-$i" | grep "^$tag" | grep -v "$id\$" | sort -r | tail -n +2 | while read -r old; do $S docker rmi "$P-$i:$old" >/dev/null 2>&1 || true; done
    done; done
  else
    say 'Новая версия не поднялась, возвращаю прежнюю. Её журнал:'
    dc logs --no-color --tail 25 api web bot 2>&1 | masked 2>/dev/null || :
    exit 1   # undo does the rest
  fi
  ;;

back)
  b=$(ls -d "$backups"/zhimolost-* 2>/dev/null | while read -r d; do [ -f "$d/sources.tar.gz" ] && printf '%s %s\n' "$(stat -c %Y "$d/sources.tar.gz")" "$d"; done | sort -rn | head -1 | cut -d' ' -f2-)
  [ -n "$b" ] || die 'Копий от этой команды на сервере нет.'
  [ "$more" != with-data ] || $S gzip -t "$b/data.tar.gz" || die 'Копия данных повреждена. Ничего не менял.'
  say "Возвращаю версию до ${b##*zhimolost-}."
  put_back "$b"
  if healthy; then say 'Работает.'; else die 'Не поднялась, смотрите журнал на сервере.'; fi
  ;;

*) die "Нет такого шага: $phase" ;;
esac
