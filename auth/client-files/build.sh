#!/bin/sh
# Builds what Settings offers for download, from ../client-go and ../client-mac, and notes the hashes in BUILT.json: see README.md.
# Needs what ../client-mac/build.sh needs, and Node.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
# The public copy of this repository has no rules for private words, and no .github either. Anywhere else, missing rules stop the build.
copy=
[ -d "$here/../../deploy/public" ] || [ -d "$here/../../.github" ] || copy=yes
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

"$here/../client-mac/build.sh" "$work"
cp "$work/Hetu-Client.dmg" "$here/"
export CGO_ENABLED=0
for target in windows/amd64/hetu-client.exe linux/amd64/hetu-client-linux-x64 linux/arm64/hetu-client-linux-arm64; do
  rest=${target#*/}
  (cd "$here/../client-go" && GOOS=${target%%/*} GOARCH=${rest%%/*} go build -trimpath -buildvcs=false -ldflags="-s -w" -o "$here/${rest#*/}" .)
done
"$here/../client-front/win/build.sh" "$here"
[ -n "$copy" ] ||
  (cd "$here" && node ../client-mac/plain.js look hetu-client.exe hetu-client-linux-x64 hetu-client-linux-arm64 Hetu-Client-App.exe)
cp "$here/../client-go/VERSION" "$here/VERSION"
node "$here/sources.js"
