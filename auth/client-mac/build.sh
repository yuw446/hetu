#!/bin/sh
# Builds the Mac app and its disk image, on any system: ./build.sh <folder for the results>
# Needs Go, Node, rcodesign (cargo install apple-codesign) and Python with pycdlib.
# Without a certificate the app is signed "ad hoc": it runs, but a Mac that downloaded it with a browser asks its owner first.
# With one, SIGN holds rcodesign's arguments for it, such as "--p12-file id.p12 --p12-password-file pass --for-notarization".
set -eu
here=$(cd "$(dirname "$0")" && pwd)
# The public copy of this repository has no rules for private words, and no .github either. Anywhere else, missing rules stop the build.
copy=
[ -d "$here/../../deploy/public" ] || [ -d "$here/../../.github" ] || copy=yes
mkdir -p "$1"
out=$(cd "$1" && pwd)
version=$(cat "$here/../client-go/VERSION")
rm -rf "$out/mac" "$out/Hetu-Client.dmg"
app="$out/mac/Hetu Client.app/Contents"
mkdir -p "$app/MacOS" "$app/Resources"

export GOOS=darwin GOARCH=arm64 CGO_ENABLED=0
(cd "$here/../client-go" && go build -trimpath -buildvcs=false -ldflags="-s -w" -o "$app/MacOS/hetu-client" .)
(cd "$here" && go build -trimpath -buildvcs=false -ldflags="-s -w" -o "$app/MacOS/Hetu Client" .)
cp "$here/AppIcon.icns" "$app/Resources/"

# The program that opens boards without the internet, and the Node it runs on: the same major version as the server's.
if [ -f "$here/../home/index.js" ]; then
  node=v24.24.0 file=node-v24.24.0-darwin-arm64.tar.gz
  sum=a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14
  keep="${XDG_CACHE_HOME:-$HOME/.cache}/hetu-client"
  mkdir -p "$keep" "$app/Resources/hetu"
  [ -f "$keep/$file" ] || { curl -fsSL -o "$keep/$file.part" "https://nodejs.org/dist/$node/$file" && mv "$keep/$file.part" "$keep/$file"; }
  echo "$sum  $keep/$file" | sha256sum -c - >&2
  tar -xzf "$keep/$file" -C "$app/MacOS" --strip-components=2 "node-$node-darwin-arm64/bin/node"
  tar -xzf "$keep/$file" -C "$app/Resources/hetu" --strip-components=1 "node-$node-darwin-arm64/LICENSE"
  mv "$app/Resources/hetu/LICENSE" "$app/Resources/hetu/NODE-LICENSE"
  for part in src desk home package.json; do cp -R "$here/../$part" "$app/Resources/hetu/"; done
  mkdir "$app/Resources/pieces" # home/ finds the code for notes beside it, as in the repository
  for part in src package.json; do cp -R "$here/../../pieces/$part" "$app/Resources/pieces/"; done
  mkdir "$app/Resources/hetu/client-files" # the server reads the client's version there
  cp "$here/../client-go/VERSION" "$app/Resources/hetu/client-files/"
  # Anyone may download the app, so Faye's name and what's private go. The public copy of this repository has neither, nor the rules for it.
  [ -n "$copy" ] || node "$here/plain.js" words "$app"
fi
sed "s/VERSION/$version/" "$here/Info.plist" > "$app/Info.plist"

# shellcheck disable=SC2086
rcodesign sign ${SIGN:-} "$out/mac/Hetu Client.app"
[ -n "$copy" ] || node "$here/plain.js" look "$out/mac"
python3 "$here/dmg.py" "$out/mac" "$out/Hetu-Client.dmg"
