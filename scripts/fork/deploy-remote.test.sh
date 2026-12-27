#!/bin/dash
# Runs deploy-remote.sh against a pretend server in /tmp: real rsync, tar and gzip, a stub docker that keeps its images as
# files. Checks every way a switch can end. Linux or WSL: dash scripts/fork/deploy-remote.test.sh scripts/fork/deploy-remote.sh
set -u
SCRIPT=$1 W=$(mktemp -d /tmp/zhsim.XXXXXX); trap 'rm -rf "$W"' EXIT
mkdir -p "$W/bin"
cat > "$W/bin/sudo" <<'E'
#!/bin/dash
[ "$1" = -n ] && shift
exec "$@"
E
cat > "$W/bin/sleep" <<'E'
#!/bin/dash
exit 0
E
cat > "$W/bin/chown" <<'E'
#!/bin/dash
exit 0
E
cat > "$W/bin/tar" <<'E'
#!/bin/dash
# FAIL_TAR=data: the disk is full while the diaries are being copied; unpack: while they are being put back
[ "${FAIL_TAR:-}" != unpack ] || case " $* " in *" -xzf "*data.tar.gz*) echo half > "$2/half"; echo "tar: No space left on device" >&2; exit 2;; esac
case "${FAIL_TAR:-} $*" in "data "*data.tar.gz*" -czf "*|"data "*"-czf "*data.tar.gz*) echo "tar: No space left on device" >&2; exit 2;; esac
exec /usr/bin/tar "$@"
E
cat > "$W/bin/rsync" <<'E'
#!/bin/dash
# FAIL_RSYNC=1: the first copy of the new sources breaks half-way
if [ -n "${FAIL_RSYNC:-}" ] && [ ! -e "$SIM/rsync-failed" ]; then : > "$SIM/rsync-failed"; echo half > "$SIM/srv/app/half.txt"; echo "rsync: No space left on device" >&2; exit 11; fi
exec /usr/bin/rsync "$@"
E
cat > "$W/bin/docker" <<'E'
#!/bin/dash
I=$SIM/img; f() { echo "$I/$(echo "$1" | tr ':' '~')"; }
case $1 in
tag) [ -e "$(f "$2")" ] || { echo "No such image: $2" >&2; exit 1; }; [ "$2" = "$3" ] || cp "$(f "$2")" "$(f "$3")";;
rmi) rm "$(f "$2")";;
image) for x in "$I/$5~"*; do echo "${x##*~}"; done;;
inspect) if [ ! -s "$SIM/running" ]; then echo exited; elif grep -q bad "$SIM/running"; then echo unhealthy; else echo healthy; fi;;
compose) shift; while [ $# -gt 0 ]; do case $1 in --project-directory|-f|--profile) shift 2;; *) break;; esac; done
  echo "$*" >> "$SIM/compose.log"
  case $1 in
  stop) : > "$SIM/running"; [ -z "${WRITE_AT_STOP:-}" ] || echo late >> "$SIM/srv/app/data/db.json";;
  # As the real one: a service that is not named is only made anew when its `image:` changed, and the bot has no such line.
  up) cat "$(f opengym-telegram-api:local)" > "$SIM/running"; case " $* " in *" --force-recreate "*" bot "*|*" --force-recreate "*" bot") cat "$(f opengym-telegram-bot:latest)" > "$SIM/bot";; esac;;
  config) printf 'api\nweb\nbot\ncloudflared\n';;
  ps) echo c1;;
  logs) i=0; while [ $i -lt 400 ]; do echo "line $i 123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"; i=$((i+1)); done;;
  esac;;
esac
E
chmod +x "$W"/bin/*
bad=0; ok() { if eval "$2"; then echo "  ok   $1"; else echo "  FAIL $1   [$2]"; bad=1; fi; }
img() { cat "$SIM/img/opengym-telegram-$1" 2>/dev/null; }
fresh() {   # a server that runs version one
  export SIM=$W/$1; export HOME=$SIM/home; A=$SIM/srv/app; mkdir -p "$SIM/img" "$HOME" "$A/data" "$A/catalogue/media" "$A/.secrets"
  echo one > "$A/code.txt"; echo x > "$A/only-old.txt"; echo y > "$A/compose.telegram.yml"; echo S=1 > "$A/.env"; echo tok > "$A/.secrets/t"; echo diary > "$A/data/db.json"; echo gif > "$A/catalogue/media/1.gif"
  for i in api~local web~local bot~latest; do echo v1 > "$SIM/img/opengym-telegram-$i"; done; echo v1 > "$SIM/running"
}
prepare() {   # what `open`, `build` and `rehearse` leave behind
  mkdir -p "$A-next/catalogue/media"; echo "$2" > "$A-next/code.txt"; echo y > "$A-next/compose.telegram.yml"; echo gif > "$A-next/catalogue/media/1.gif"; echo "$1" > "$A-next/.ready"
  for i in api web bot; do echo "$2" > "$SIM/img/opengym-telegram-$i~$1"; done
}
go() { PATH=$W/bin:$PATH dash -s -- "$1" "$A" "$2" telegram,cloudflare ${3:-} < "$SCRIPT"; }
b() { ls -d "$HOME/backups/$1"* 2>/dev/null | wc -l; }

echo 'A. A switch that works, then back, then back with the data'
fresh a; prepare 20261227-aaaaaaaaa v2; WRITE_AT_STOP=1 go switch 20261227-aaaaaaaaa > "$W/out" 2>&1; rc=$?
ok 'exit code 0' "[ $rc = 0 ]"; ok 'v2 runs, the bot too, the tunnel is left alone' '[ "$(cat $SIM/running)" = v2 ] && [ "$(cat $SIM/bot)" = v2 ] && ! grep -q "force-recreate.*cloudflared" $SIM/compose.log'; ok 'new sources, old file gone' '[ "$(cat $A/code.txt)" = v2 ] && [ ! -e $A/only-old.txt ]'
ok 'data, settings and pictures in place' '[ -s $A/data/db.json ] && [ -s $A/.env ] && [ -s $A/.secrets/t ] && [ -s $A/catalogue/media/1.gif ]'; ok 'build folder gone' '[ ! -e $A-next ]'
ok 'the copy has what the server wrote as it stopped' '/usr/bin/tar -xOzf $HOME/backups/zhimolost-20261227-aaaaaaaaa/data.tar.gz data/db.json | grep -q late'
echo new >> "$A/data/db.json"; go back - > "$W/out" 2>&1; rc=$?
ok 'back: exit 0, v1 runs with its bot, old sources, new entries stay' "[ $rc = 0 ] && [ \"\$(cat \$SIM/running)\" = v1 ] && [ \"\$(cat \$SIM/bot)\" = v1 ] && [ \"\$(cat \$A/code.txt)\" = one ] && [ -e \$A/only-old.txt ] && grep -q new \$A/data/db.json"
: > "$SIM/compose.log"; FAIL_TAR=unpack go back - with-data > "$W/out" 2>&1; rc=$?
ok 'back with data on a full disk: refused before anything is touched' "[ $rc = 1 ] && [ ! -s \$SIM/compose.log ] && grep -q new \$A/data/db.json && [ ! -e \$A/data.bak-unpack ]"
go back - with-data > "$W/out" 2>&1; rc=$?
ok 'back with data: the copy is back, what was there is aside' "[ $rc = 0 ] && ! grep -q new \$A/data/db.json && grep -q late \$A/data/db.json && grep -q new \$A/data.bak-2*/db.json && [ ! -e \$A/data.bak-unpack ]"
echo broken > "$HOME/backups/zhimolost-20261227-aaaaaaaaa/data.tar.gz"; : > "$SIM/compose.log"; go back - with-data > "$W/out" 2>&1; rc=$?
ok 'a broken copy of the data: refused before anything is touched' "[ $rc = 1 ] && [ ! -s \$SIM/compose.log ] && grep -q late \$A/data/db.json"

echo 'B. The new version does not come up; then the same commit again, mended'
fresh b; prepare 20261227-bbbbbbbbb bad; go switch 20261227-bbbbbbbbb > "$W/out" 2>&1; rc=$?
ok 'exit code 1' "[ $rc = 1 ]"; ok 'v1 runs with its sources' '[ "$(cat $SIM/running)" = v1 ] && [ "$(cat $A/code.txt)" = one ] && [ -e $A/only-old.txt ]'
ok 'no token in the log shown' '! grep -q AAAAAAAA $W/out && grep -q "line 1" $W/out'; ok 'its copy is kept under failed-' '[ $(b failed-) = 1 ] && [ $(b zhimolost-) = 0 ]'; ok 'said so' 'grep -q "Прежняя версия работает" $W/out'
prepare 20261227-bbbbbbbbb v2; go switch 20261227-bbbbbbbbb > "$W/out" 2>&1; rc=$?; ok 'the same commit goes the second time' "[ $rc = 0 ] && [ \"\$(cat \$SIM/running)\" = v2 ]"

echo 'C. The connection goes away right after the start'
fresh c; prepare 20261227-ccccccccc v2; go switch 20261227-ccccccccc 2>&1 | true; sleep 1
ok 'the switch still came to its end' '[ "$(cat $SIM/running)" = v2 ] && [ "$(cat $A/code.txt)" = v2 ] && [ ! -e $A-next ]'
fresh c2; prepare 20261227-ccccccccc bad; go switch 20261227-ccccccccc 2>&1 | true; sleep 1
ok 'and with a bad version, to its way back' '[ "$(cat $SIM/running)" = v1 ] && [ "$(cat $A/code.txt)" = one ] && [ $(b failed-) = 1 ]'

echo 'D. The disk fills up'
fresh d; prepare 20261227-ddddddddd v2; FAIL_TAR=data go switch 20261227-ddddddddd > "$W/out" 2>&1; rc=$?
ok 'while the diaries are copied: v1 runs, nothing was laid over it' "[ $rc = 1 ] && [ \"\$(cat \$SIM/running)\" = v1 ] && [ \"\$(cat \$A/code.txt)\" = one ] && [ \$(b zhimolost-) = 0 ]"
fresh d2; prepare 20261227-ddddddddd v2; FAIL_RSYNC=1 go switch 20261227-ddddddddd > "$W/out" 2>&1; rc=$?
ok 'while the sources are laid: v1 with its own sources whole' "[ $rc = 1 ] && [ \"\$(cat \$SIM/running)\" = v1 ] && [ \"\$(cat \$A/code.txt)\" = one ] && [ -e \$A/only-old.txt ] && [ ! -e \$A/half.txt ] && [ -s \$A/data/db.json ]"

echo 'E. Four switches in one day'
fresh e; for v in f1 e2 a3 05; do prepare 20261227-${v}xxxxxxx v-$v; go switch 20261227-${v}xxxxxxx > "$W/out" 2>&1; /usr/bin/sleep 1.1; done
ok 'the way back from the last one is there' '[ "$(img api~before-20261227-05xxxxxxx)" = v-a3 ]'; ok 'old images go' '[ $(ls $SIM/img | grep -c "api~") -le 5 ]'
go back - > "$W/out" 2>&1; ok 'and works' '[ "$(cat $SIM/running)" = v-a3 ] && [ "$(cat $A/code.txt)" = v-a3 ]'
[ $bad = 0 ] && echo 'ALL OK' || { echo 'SOMETHING FAILED, the last output:'; cat "$W/out"; exit 1; }
