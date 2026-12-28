#!/bin/sh
# Makes rsrc_windows_amd64.syso, which is kept here: the icons, and the manifest that says how Windows should treat the app. Only needed after
# changing one of them. It takes go-winres 0.3.3 (go install github.com/tc-hib/go-winres@v0.3.3). Its version details have no
# number, or every release would change it.
set -eu
cd "$(dirname "$0")"
go-winres make --in resources.json --arch amd64 --out rsrc
