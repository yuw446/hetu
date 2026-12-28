#!/bin/sh
# Gets the Hetu client's downloads, which "Add a computer" in Settings offers (../auth/client-files/README.md). They're on a branch of their own,
# which no release signs. So only the files that BUILT.json names are taken, and only when they're the very ones it names.
set -eu
cd "$(dirname "$0")/.."
git fetch -q --no-tags --depth 1 origin client-files
to=auth/client-files part=$(mktemp)
trap 'rm -f "$part"' EXIT
sed -nE 's/^ *"([A-Za-z0-9.-]+)": "([0-9a-f]{64})",?$/\1 \2/p' "$to/BUILT.json" | while read -r file hash; do
  case "$file" in sources|words) continue ;; esac
  git cat-file blob "FETCH_HEAD:$file" > "$part"
  [ "$(sha256sum "$part" | cut -d' ' -f1)" = "$hash" ] || { echo "$file isn't the one this version of Hetu names, so it was left out." >&2; rm -f "$to/$file"; continue; }
  cat "$part" > "$to/$file"
done
# The apps' own updates, signed with a key of their own, which the apps look at.
for u in UPDATE.json UPDATE-windows.json; do
  if git cat-file blob "FETCH_HEAD:$u" > "$part" 2>/dev/null; then cat "$part" > "$to/$u"; fi
done
