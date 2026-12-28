#!/bin/sh
# Run on the server after a deploy that adds limits or addresses to nginx-hetu.conf:
#   sudo sh /opt/intranet-graph/deploy/nginx-add.sh
# Puts each limit_req_zone, each error_page and each location that nginx-hetu.conf has and the live site doesn't into the live site, and says which.
# Turns HTTP/2 on there too, but only with an nginx that has the repairs of November 2026 (safe_h2 below).
# certbot has added to the live file, so it's never replaced, and what is already in it stays as it is: one that has changed in
# nginx-hetu.conf is only named, to be looked at by hand. Only the place of the desk's own files (/desk/v/) is replaced, since its limit has to grow
# with their number. The old file is kept in /var/backups, and goes back if nginx refuses the
# result or doesn't take it up. Running it again changes nothing.
set -eu
REPO=${REPO:-/opt/intranet-graph} KEEP=${KEEP:-/var/backups} SITE=${SITE:-/etc/nginx/sites-available/hetu.home.test} PID=${PID:-/run/nginx.pid} PROC=${PROC:-/proc}
[ "$(id -u)" -eq 0 ] || { echo "Run it with sudo." >&2; exit 1; }
FROM=$REPO/deploy/nginx-hetu.conf
[ -f "$FROM" ] && [ -f "$SITE" ] || { echo "Stopped: $FROM or $SITE isn't there. Nothing changed." >&2; exit 1; }

tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
# Every limit and address of a file, one to a line: its name, a tab, then all of it with \001 for a new line. Spaces and comments don't count.
list() {
  awk '
    function tidy(s) { sub(/[ \t]#.*$/, "", s); gsub(/[ \t]+/, " ", s); sub(/^ /, "", s); sub(/ $/, "", s); return s }
    function braces(s,  a, b) { a = gsub(/\{/, "{", s); b = gsub(/\}/, "}", s); return a - b }
    /^[ \t]*#/ { if (deep) all = all "\001" $0; next }
    !deep && /^limit_req_zone / { match($0, /zone=[a-z]+/); print "limit " substr($0, RSTART + 5, RLENGTH - 5) "\t" tidy($0) "\t" $0; next }
    !deep && /^[ \t]*error_page / { split(tidy($0), w, " "); print w[1] " " w[2] "\t" tidy($0) "\t" $0; next }
    !deep && /^[ \t]*location / { name = $0; sub(/[ \t]*\{.*/, "", name); name = tidy(name); all = $0; plain = tidy($0); deep = braces($0); if (!deep) print name "\t" plain "\t" all; next }
    deep { all = all "\001" $0; t = tidy($0); if (t != "") plain = plain " " t; deep += braces($0); if (!deep) print name "\t" plain "\t" all }' "$1"
}
list "$FROM" > "$tmp/ours"; list "$SITE" > "$tmp/live"
awk -F '\t' -v dir="$tmp" '
  NR == FNR { live[$1] = $2; next }
  !($1 in live) { print $3 > (dir "/" ($1 ~ /^limit / ? "zones" : "places")); print "nginx: added " $1; next }
  live[$1] != $2 && $1 == "location ^~ /desk/v/" { print $3 > (dir "/places"); print "" > (dir "/renew"); print "nginx: brought up to date " $1; next }
  live[$1] != $2 { print "nginx: left as it is, though nginx-hetu.conf now has it differently: " $1 }' "$tmp/live" "$tmp/ours" > "$tmp/what"
# HTTP/2 lets a browser ask for all of the desk's files at once, not six at a time. Before the repairs of CVE-2026-123007 and CVE-2026-123633 a stranger
# could crash nginx through it, so it stays off unless this nginx surely has them, and says why. Ubuntu 26.04 repaired its 1.28.3 in the package, which
# `nginx -v` doesn't tell. Any other nginx goes by its own number.
safe_h2() {
  package=$(dpkg-query -W -f '${Version}' nginx 2> /dev/null) || package=
  case $package in
    1.28.3-*ubuntu*)
      dpkg --compare-versions "$package" ge 1.28.3-2ubuntu1.13 || { why="nginx $package has faults in it that 1.28.3-2ubuntu1.13 repairs"; return 1; } ;;
    *)
      number=$(nginx -v 2>&1 | sed -n 's|^nginx version: nginx/\([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\).*|\1|p')
      echo "$number" | awk -F . '{ n = $1 * 1000000 + $2 * 1000 + $3 } END { exit !((n >= 1030007 && n < 1031000) || n >= 1031009) }' ||
        { why="nginx ${number:-of an unknown version} may have faults in it that 1.30.7 and 1.31.9 repair"; return 1; } ;;
  esac
  # An update changes the file on the disk, and the old program can still be the one that runs.
  runs=$(cat "$PID" 2> /dev/null) && runs=$(readlink "$PROC/$runs/exe") || { why="the nginx that runs wasn't found"; return 1; }
  case $runs in *"(deleted)") why="the nginx that runs is older than the one installed: restart it with systemctl restart nginx, then run this again"; return 1 ;; esac
}
h2=
if grep -Eq '^[ \t]*(http2 on;|listen [^#]*443 ssl[^#]* http2)' "$SITE"; then
  safe_h2 || echo "nginx: HTTP/2 IS ON AND SHOULD BE OFF: $why" >> "$tmp/what"
elif grep -Eq '^[ \t]*listen [^#]*443 ssl' "$SITE"; then
  if safe_h2; then h2=1; echo "nginx: added http2" >> "$tmp/what"; else echo "nginx: HTTP/2 stays off: $why" >> "$tmp/what"; fi
fi
if [ ! "$h2" ] && [ ! -f "$tmp/zones" ] && [ ! -f "$tmp/places" ]; then cat "$tmp/what"; echo "nginx: nothing to add"; exit 0; fi
touch "$tmp/zones" "$tmp/places"

# Limits go after the live site's first one, the rest in front of its "location ^~ /desk/".
renew=; [ ! -f "$tmp/renew" ] || renew=1
awk -v zones="$tmp/zones" -v places="$tmp/places" -v h2="$h2" -v renew="$renew" '
  function braces(s,  a, b) { if (s ~ /^[ \t]*#/) return 0; sub(/[ \t]#.*$/, "", s); a = gsub(/\{/, "{", s); b = gsub(/\}/, "}", s); return a - b }
  function put(file, line) { while ((getline line < file) > 0) { gsub(/\001/, "\n", line); print line } close(file) }
  out { deep += braces($0); if (deep < 1) out = 0; next }
  renew && /^[ \t]*location \^~ \/desk\/v\/ \{/ { deep = braces($0); out = deep > 0; next }
  h2 && /^[ \t]*listen [^#]*443 ssl/ { print "    http2 on;"; h2 = "" }
  !z && /^limit_req_zone / { print; put(zones); z = 1; next }
  !p && /^[ \t]*location \^~ \/desk\/ \{/ { put(places); p = 1 }
  { print }
  END { if (!z || !p) exit 3 }' "$SITE" > "$tmp/new" || { echo "Stopped: $SITE isn't as expected. Nothing changed." >&2; exit 1; }
old=$KEEP/$(basename "$SITE").$(date +%Y%m%d-%H%M%S)
cp -p "$SITE" "$old"
back() { cat "$old" > "$SITE"; cat "$tmp/said" >&2; echo "Stopped: $1, so the old site file is back. Nothing changed." >&2; exit 1; }
cat "$tmp/new" > "$SITE"
nginx -t 2> "$tmp/said" || back "nginx refused it"
systemctl reload nginx 2> "$tmp/said" || back "nginx didn't reload"
cat "$tmp/what"; echo "nginx: done. The file as it was: $old"
