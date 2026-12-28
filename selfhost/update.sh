#!/bin/sh
# Updates this Hetu to the newest signed release, with a backup first: sh update.sh   (README.md, "Update")
#   sh update.sh check    says whether the code that's here is a signed release, and changes nothing
set -eu
cd "$(dirname "$0")"
stop() { echo "Stopped: $*" >&2; exit 1; }

# Whether this is release $1, signed with a key that this Hetu knows already. A signature of another kind never counts, whatever this server's git is set to.
signed() {
  [ "$(git for-each-ref --format='%(objecttype) %(tag) %(type)' "refs/hetu/$1")" = "tag $1 commit" ] &&
    git -c gpg.format=ssh -c gpg.ssh.allowedSignersFile="$PWD/release-keys" -c gpg.ssh.program=ssh-keygen \
      -c gpg.program=false -c gpg.openpgp.program=false -c gpg.x509.program=false verify-tag "refs/hetu/$1" 2>/dev/null
}

# The releases there are, the newest first. They're kept apart from tags of one's own, and one that was moved is seen as it is now.
releases() {
  git fetch -q --no-tags --prune origin '+refs/tags/v*:refs/hetu/v*' || stop "the releases didn't come. Nothing was changed."
  git for-each-ref --format='%(refname:lstrip=2)' refs/hetu | grep -E '^v[1-9][0-9]{0,8}$' | sort -t v -k 2 -n -r || true
}

newest() {
  for r in $(releases); do
    if signed "$r"; then echo "$r"; return; fi
    echo "  $r isn't signed with a key this Hetu knows, so it's passed over." >&2
  done
}

# All of it is read before any of it runs, because an update replaces this file too.
main() {
  command -v ssh-keygen >/dev/null || stop "ssh-keygen isn't here, which checks the signature. It comes with OpenSSH."
  grep -q '^releases ' release-keys || stop "release-keys names no key yet, so no update can be checked. Nothing was changed."
  here=$(git rev-parse HEAD)

  if [ "${1:-}" = check ]; then
    [ -z "$(git status --porcelain)" ] || stop "files here were changed or added since the release: git status"
    for r in $(releases); do
      if [ "$(git rev-parse "refs/hetu/$r^{commit}")" = "$here" ] && signed "$r"; then echo "This is $r, and its signature is right."; return; fi
    done
    stop "the code that's here isn't a signed release."
  fi

  echo "== The newest release"
  to=$(newest)
  [ -n "$to" ] || stop "there's no signed release. Nothing was changed."
  git merge-base --is-ancestor "$here" "refs/hetu/$to^{commit}" ||
    stop "the newest signed release, $to, doesn't follow what's here. Either the code here was changed, or an old release is offered as new. Nothing was changed."
  echo "  $to, of $(git for-each-ref --format='%(taggerdate:short)' "refs/hetu/$to"). Its signature is right."

  echo "== A backup first"
  mkdir -p "$HOME/hetu-backups" && chmod 700 "$HOME/hetu-backups"
  b=$HOME/hetu-backups/$(date +%F-%H%M%S).tar.gz
  if ! (umask 077; docker compose exec -T hetu node backup.js > "$b") || [ "$(tar -tzf "$b" 2>/dev/null | grep -c '\.db$')" -lt 3 ]; then
    rm -f "$b"; stop "the backup didn't work, so nothing was changed. Is Hetu running? docker compose ps"
  fi
  echo "  $b"

  git -c advice.detachedHead=false -c core.hooksPath=/dev/null checkout -q --detach "refs/hetu/$to^{commit}" ||
    stop "files of Hetu's were changed here, so the release couldn't take their place. What ran before still runs."
  sh client-files.sh || echo "  Without the client's downloads. Hetu works, and Settings offers none."

  echo "== Building"
  docker compose build -q --pull || stop "it didn't build. What ran before still runs."
  docker compose pull -q caddy || echo "  Caddy stays at the version it has."
  was=$(git rev-parse --short "$here")
  docker compose up -d --wait --wait-timeout 180 || stop "it doesn't answer. What it says: docker compose logs --tail 30 hetu. The version before was $was (README.md, \"Going back\")."
  echo "Updated to $to. The version before was $was."
}
main "$@"
exit
