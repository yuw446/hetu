#!/bin/sh
# A test copy of Hetu on port 8799, with one small wired board, for try.mjs. Its data goes when it ends.
R=$(cd "$(dirname "$0")/../../.." && pwd); D=$(mktemp -d); trap 'rm -rf "$D"' EXIT; N="node --disable-warning=ExperimentalWarning"
$N "$R/auth/client-room/try/board.mjs" "$R" "$D" >/dev/null || exit 1
cd "$R/auth" && DATA_DIR=$D DB_PATH=$D/auth.db PORT=8799 DEV_LOGIN_EMAIL=fran@example.com SIGNIN_EMAILS=fran@example.com OWNER_EMAILS=fran@example.com ADMIN_TOKEN=test-token-test-token-test-token-0001 APP_HETU_RESOURCES=http://127.0.0.1:8792/mcp $N src/server.js
