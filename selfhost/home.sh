#!/bin/sh
# Hetu on your own computer, with one command: sh home.sh   (README.md, "At home")
#   sh home.sh          starts it, the first time by making it, and gives a link that signs you in
#   sh home.sh stop     stops it and keeps everything in it
#   sh home.sh backup   writes a backup into the folder hetu-backups in your home folder
#   sh home.sh update   takes the newest signed release, with a backup first
set -eu
cd "$(dirname "$0")"
stop() { echo "Stopped: $*" >&2; exit 1; }
export COMPOSE_FILE=compose.yaml:home.yaml COMPOSE_PATH_SEPARATOR=: COMPOSE_ENV_FILES=.env.home

main() {
  case "${1:-}" in ''|stop|backup|update) ;; *) stop "it's sh home.sh, or with stop, backup or update after it." ;; esac
  command -v docker >/dev/null || stop "Docker isn't here. Get it from https://docs.docker.com/get-started/get-docker/, open it, then run this again."
  docker compose version >/dev/null 2>&1 || stop "Docker's compose plugin isn't here: https://docs.docker.com/compose/install/"
  docker info >/dev/null 2>&1 || stop "Docker isn't running, or you may not use it. Open Docker, wait until it says it's running, then run this again."
  v=$(docker version --format '{{.Server.Version}}' 2>/dev/null | cut -d . -f 1 | tr -cd 0-9)
  [ "${v:-28}" -ge 28 ] || echo "Note: this Docker is old, and may let others on your network reach Hetu's sign-in page. Update it to version 28 or newer." >&2

  if [ ! -f .env.home ]; then
    [ -z "${1:-}" ] || stop "there's no Hetu here yet. Start with: sh home.sh"
    settings
  fi
  case "${1:-}" in
    stop) docker compose stop; echo "Hetu has stopped. Everything in it is kept. To go on: sh home.sh"; return ;;
    backup) backup; return ;;
    update) sh update.sh; return ;;
  esac

  if [ -z "$(docker compose images -q hetu 2>/dev/null)" ]; then
    echo "Making Hetu. The first time takes a few minutes."
    sh client-files.sh || echo "  Without the client's downloads. Hetu works, and Settings offers none."
    docker compose build -q || stop "it couldn't be made. What went wrong is above."
  fi
  docker compose up -d --wait --wait-timeout 180 ||
    stop "Hetu doesn't answer. If it says that the port is taken, put another number in .env.home. Otherwise: docker logs --tail 20 hetu-home-hetu-1"
  link=$(docker compose exec -T hetu node link.js)
  echo
  echo "Hetu is ready. This link opens it once, within 15 minutes:"
  echo
  echo "  $link"
  echo
  echo "In that browser, http://localhost:$(sed -n 's/^HETU_HOME_PORT=//p' .env.home) is enough from then on. Anywhere else, or after signing out: sh home.sh"
}

# One question, and an answer for someone who only presses Return, or where nobody can be asked.
settings() {
  name=${HETU_OWNER_NAME:-}
  if [ -z "$name" ]; then
    me=$(id -un | tr -cd 'A-Za-z' | cut -c 1-40)
    me=$(printf %s "${me:-me}" | cut -c 1 | tr '[:lower:]' '[:upper:]')$(printf %s "${me:-me}" | cut -c 2-)
    if (: < /dev/tty) 2>/dev/null; then
      printf 'What should Hetu call you? [%s] ' "$me" > /dev/tty
      read -r name < /dev/tty || true
    fi
    name=${name:-$me}
  fi
  (umask 077; cat > .env.home.new <<END
# The settings of your Hetu at home (home.sh). The others from .env.example work here too, except those for Google and the address.
HETU_OWNER_NAME=$name
# Who the boards belong to. It's sent nowhere.
HETU_OWNER=${HETU_OWNER:-me@hetu.home}
HETU_DOMAIN=localhost
HETU_HOME_PORT=${HETU_HOME_PORT:-8800}
END
  )
  mv .env.home.new .env.home
}

backup() {
  mkdir -p "$HOME/hetu-backups" && chmod 700 "$HOME/hetu-backups"
  b=$HOME/hetu-backups/home-$(date +%F-%H%M%S).tar.gz
  if ! (umask 077; docker compose exec -T hetu node backup.js > "$b") || [ "$(tar -tzf "$b" 2>/dev/null | grep -c '\.db$')" -lt 3 ]; then
    rm -f "$b"; stop "the backup didn't work. Is Hetu running? sh home.sh"
  fi
  echo "$b"
}
main "$@"
exit
