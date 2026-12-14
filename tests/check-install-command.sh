#!/bin/sh
# Regression check for the README installation checks: a failed herdr-app
# check must stop the loop and exit nonzero; a passing run exits zero.
#
# Uses a fake herdr-app on PATH and a fake app home. No real installation or
# network is touched. Run: sh tests/check-install-command.sh

set -u
WORK=${TMPDIR:-/tmp}/bastion-install-$$
trap 'rm -rf "$WORK" "$WORK/bin"' EXIT
mkdir -p "$WORK/bin" "$WORK/home/mods" || exit 1

cat > "$WORK/bin/herdr-app" <<'EOF'
#!/bin/sh
# Fake: exit 3 when the checked mod's basename is on $FAIL_MODS.
[ "${FAIL_MODS:-}" = "" ] && exit 0
base=$(basename "$2")  # $1 is the "check" verb
case ",$FAIL_MODS," in
  *",$base,"*) exit 3 ;;
esac
exit 0
EOF
chmod +x "$WORK/bin/herdr-app"

for mod in spaces agents chrome tabs status; do
  mkdir -p "$WORK/home/mods/bastion-community-$mod"
done

run_checks() {
  (
    # Exactly the README's block, including its set -e.
    set -e
    export HERDR_APP_HOME="$WORK/home"
    for mod in spaces agents chrome tabs status; do
      herdr-app check "$HERDR_APP_HOME/mods/bastion-community-$mod" || exit "$?"
    done
  )
}

PATH="$WORK/bin:$PATH"
export PATH

export FAIL_MODS=""
run_checks
check_rc=$?
if [ "$check_rc" -eq 0 ]; then
  echo "  ok: all checks passing exits 0"
else
  echo "  FAIL: passing checks exited $check_rc"
  exit 1
fi

export FAIL_MODS="bastion-community-tabs"
run_checks
check_rc=$?
if [ "$check_rc" -eq 0 ]; then
  echo "  FAIL: a failed 'bastion-community-tabs' check exited 0 (failure not propagated)"
  exit 1
fi
if [ "$check_rc" -eq 3 ]; then
  echo "  ok: failed check stops the loop with the check's exit status ($check_rc)"
else
  echo "  FAIL: failed check exited $check_rc, expected 3"
  exit 1
fi

echo "OK: installation checks propagate failure"
