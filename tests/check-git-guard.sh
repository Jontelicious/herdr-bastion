#!/bin/sh
# Git network-boundary regression checks for the Bastion Community Spaces mod.
#
# Reproduces, with disposable local repositories only (file:// transports, no
# network hosts), every branch of the mod's ahead/behind decision:
#   - a healthy repo yields parseable counts under the fetch guard;
#   - a shallow repo is detected and must omit counts;
#   - a partial-clone repo with missing objects must fail the guarded walk and
#     must not fetch anything (no new packfiles);
#   - the unguarded control command DOES fetch (proving the boundary is real);
#   - a Git that rejects the guard flag fails, so old versions omit counts.
#
# Run: sh tests/check-git-guard.sh

set -u
WORK=${TMPDIR:-/tmp}/bastion-gitguard-$$
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK" || exit 1

fail=0
ok() { echo "  ok: $1"; }
bad() { echo "  FAIL: $1"; fail=1; }

echo "== disposable repositories in $WORK"

# Origin with two commits.
git init -q "$WORK/origin" 2>/dev/null || { bad "cannot create origin"; exit 1; }
git -C "$WORK/origin" config user.email t@example.invalid
git -C "$WORK/origin" config user.name t
echo one > "$WORK/origin/f.txt"
git -C "$WORK/origin" add f.txt
git -C "$WORK/origin" commit -qm one
echo two >> "$WORK/origin/f.txt"
git -C "$WORK/origin" commit -qam two

GUARDED="--no-lazy-fetch rev-list --missing=print --left-right --count HEAD...@{upstream}"

echo "== healthy repo: guarded walk parses"
git clone -q "file://$WORK/origin" "$WORK/plain"
out=$(cd "$WORK/plain" && timeout 10 git $GUARDED)
rc=$?
if [ $rc -eq 0 ] && printf '%s' "$out" | awk -F'\t' 'NF==2 && $1 ~ /^[0-9]+$/ && $2 ~ /^[0-9]+$/ {found=1} END {exit !found}'; then
  ok "exit 0, output '$(printf '%s' "$out" | tr '\t\r' '/-')'"
else
  bad "guarded walk on a healthy repo (exit $rc, out '$out')"
fi

echo "== shallow repo: detected so counts are omitted"
git clone -q --depth 1 "file://$WORK/origin" "$WORK/shallow"
shallow=$(git -C "$WORK/shallow" rev-parse --is-shallow-repository)
[ "$shallow" = "true" ] && ok "is-shallow-repository reports true" \
  || bad "shallow detection returned '$shallow'"

echo "== partial clone with missing objects: guarded walk fails and fetches nothing"
git clone -q "file://$WORK/origin" "$WORK/prom"
git -C "$WORK/prom" config gc.auto 0
git -C "$WORK/prom" config maintenance.auto false
git -C "$WORK/prom" config extensions.partialclone origin
git -C "$WORK/prom" config remote.origin.promisor true
pack=$(ls "$WORK/prom/.git/objects/pack"/*.pack 2>/dev/null | head -1)
cp "$pack" "$WORK/prom.pack"
( cd "$WORK/prom" && rm -f .git/objects/pack/* && git unpack-objects -q < "$WORK/prom.pack" )
# Remove every commit object: the guarded walk must not resolve them by fetching.
git -C "$WORK/prom" cat-file --batch-all-objects --batch-check='%(objectname) %(objecttype)' \
  | awk '$2=="commit"{print $1}' \
  | while read -r o; do rm -f "$WORK/prom/.git/objects/${o%${o#??}}/${o#??}"; done
before=$(ls "$WORK/prom/.git/objects/pack" 2>/dev/null | wc -l)
out=$(cd "$WORK/prom" && timeout 10 git $GUARDED 2>&1)
rc=$?
after=$(ls "$WORK/prom/.git/objects/pack" 2>/dev/null | wc -l)
[ $rc -ne 0 ] && [ "$before" = "0" ] && [ "$after" = "0" ] \
  && ok "exit $rc, no lazy fetch (packfiles before=$before after=$after)" \
  || bad "guard leaked: exit $rc, packfiles before=$before after=$after"

echo "== control: the same walk without the guard DOES fetch"
mkdir -p "$WORK/ctl"
git clone -q "file://$WORK/origin" "$WORK/ctl/prom-ctl"
git -C "$WORK/ctl/prom-ctl" config gc.auto 0
git -C "$WORK/ctl/prom-ctl" config maintenance.auto false
git -C "$WORK/ctl/prom-ctl" config extensions.partialclone origin
git -C "$WORK/ctl/prom-ctl" config remote.origin.promisor true
pack=$(ls "$WORK/ctl/prom-ctl/.git/objects/pack"/*.pack 2>/dev/null | head -1)
cp "$pack" "$WORK/ctl.pack"
( cd "$WORK/ctl/prom-ctl" && rm -f .git/objects/pack/* && git unpack-objects -q < "$WORK/ctl.pack" )
git -C "$WORK/ctl/prom-ctl" cat-file --batch-all-objects --batch-check='%(objectname) %(objecttype)' \
  | awk '$2=="commit"{print $1}' \
  | while read -r o; do rm -f "$WORK/ctl/prom-ctl/.git/objects/${o%${o#??}}/${o#??}"; done
before=$(ls "$WORK/ctl/prom-ctl/.git/objects/pack" 2>/dev/null | wc -l)
out=$(cd "$WORK/ctl/prom-ctl" && timeout 10 git rev-list --left-right --count HEAD...@{upstream} >/dev/null 2>&1)
after=$(ls "$WORK/ctl/prom-ctl/.git/objects/pack" 2>/dev/null | wc -l)
[ "$after" -gt "$before" ] \
  && ok "unguarded command fetched objects (packfiles before=$before after=$after)" \
  || bad "control unexpectedly did not fetch (before=$before after=$after)"

echo "== Git without the guard flag: command fails so counts are omitted"
out=$(cd "$WORK/plain" && git --no-such-flag rev-list --count HEAD 2>&1)
rc=$?
[ $rc -ne 0 ] && ok "unknown flag exits $rc" || bad "unknown flag exited 0"

echo "== missing upstream: guard walk fails, counts omitted"
git init -q "$WORK/noup"
git -C "$WORK/noup" config user.email t@example.invalid
git -C "$WORK/noup" config user.name t
echo x > "$WORK/noup/f.txt" && git -C "$WORK/noup" add f.txt && git -C "$WORK/noup" commit -qm x
out=$(cd "$WORK/noup" && timeout 10 git $GUARDED 2>&1)
rc=$?
[ $rc -ne 0 ] && ok "exit $rc without a tracking ref" || bad "missing upstream exited 0"

[ $fail -eq 0 ] && echo "OK: Git boundary (guard, shallow, missing objects, no unguarded fetch, old-Git fallback)" \
  || { echo "FAIL"; exit 1; }
