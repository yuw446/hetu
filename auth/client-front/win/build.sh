#!/bin/sh
# Builds the Windows app, on any system: client-front/win/build.sh <folder for the result>. It's the client with a front around it, and no terminal
# window of its own. Needs Go and Node. It keeps its symbols: virus scanners take a program without them for something that hides.
set -eu
mkdir -p "$1"
out=$(cd "$1" && pwd)
cd "$(dirname "$0")/../../client-go"
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -tags app -trimpath -buildvcs=false -ldflags="-H=windowsgui" -o "$out/Hetu-Client-App.exe" .
node ../client-front/win/stamp.js "$out/Hetu-Client-App.exe" "$(cat VERSION)"
