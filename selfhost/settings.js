// Turns the few settings a person gives (.env.example) into what Hetu's three services and nginx need.
import crypto from 'node:crypto';

const AUTH = 'http://127.0.0.1:8794',
  PIECES = 'http://127.0.0.1:8797';
const list = (v) =>
  String(v || '')
    .split(',')
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
const EMAIL = /^[^\s@,*]+@[^\s@,*]+$/,
  NAME = /^[\p{L}\p{M}][\p{L}\p{M} .-]{0,39}$/u,
  HOST = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/;

/** Where the code of a link that opens a Hetu at home is kept, as its hash (door.js). In memory: it isn't worth more than 15 minutes. */
export const CODE_FILE = '/tmp/hetu-door/code';
const DOOR = 'http://127.0.0.1:8793';

/** The address of a Hetu at home (home.sh), or '' when this is one on a server. It's always this computer's own, so none can be reached from outside this way. */
export const homeOf = (env) => (env.HETU_HOME_PORT ? `http://localhost:${Number(env.HETU_HOME_PORT)}` : '');

/** What’s wrong with the address or the owner's name, in words, or ''. */
export function problemWithName(env) {
  const host = String(env.HETU_DOMAIN || '')
    .trim()
    .toLowerCase();
  const home = !!env.HETU_HOME_PORT,
    port = String(env.HETU_HOME_PORT);
  return home && (host !== 'localhost' || !/^[1-9]\d{3,4}$/.test(port) || Number(port) > 65535)
    ? 'At home, HETU_DOMAIN has to be localhost and HETU_HOME_PORT a number from 1024 to 65535'
    : !home && !HOST.test(host)
      ? 'HETU_DOMAIN has to be the address people will open, without https://, like hetu.example.com'
      : !NAME.test(String(env.HETU_OWNER_NAME || '').trim())
        ? 'HETU_OWNER_NAME has to be what the pages call the owner, like Ada: letters, spaces, dots and - only'
        : '';
}

/** What’s wrong with the settings, in words, or ''. */
export function problemWith(env) {
  return (
    problemWithName(env) ||
    (!EMAIL.test(String(env.HETU_OWNER || '').trim())
      ? 'HETU_OWNER has to be one Google address: the owner’s'
      : list(env.HETU_PEOPLE).some((x) => !EMAIL.test(x))
        ? 'HETU_PEOPLE has to be Google addresses with commas between them, or empty'
        : !homeOf(env) && (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET)
          ? 'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are needed (README.md, “Google sign-in”)'
          : '')
  );
}

/** The keys the services use between themselves. Made once and kept in the data folder, so nobody has to make or copy any. */
export const newSecrets = () =>
  Object.fromEntries(
    ['graph', 'admin', 'piecesExport', 'piecesRelay', 'piecesDesk'].map((k) => [
      k,
      crypto.randomBytes(32).toString('hex'),
    ]),
  );

/** The one that holds the sign-ins of connected apps runs in a container of its own (compose.yaml, "apps"), and gets no secret. */
export const appsEnv = (env, dataDir) => ({
  NODE_ENV: 'production',
  PATH: env.PATH || '',
  BASE_URL: `https://${env.HETU_DOMAIN.trim().toLowerCase()}`,
  DATA_DIR: dataDir,
  APPS_SOCKET: env.APPS_SOCKET,
});

/** Each service's own environment. A service gets only what it uses, so Google's secret stays with the sign-in. */
export function envFor(env, secrets, dataDir) {
  const home = homeOf(env),
    base = home || `https://${env.HETU_DOMAIN.trim().toLowerCase()}`,
    host = new URL(base).host, // at home with its port
    owner = env.HETU_OWNER.trim().toLowerCase();
  // At home the sign-in asks door.js what it otherwise asks Google. Its secret is new at each start.
  if (home)
    env = {
      ...env,
      GOOGLE_CLIENT_ID: 'hetu-door',
      GOOGLE_CLIENT_SECRET: crypto.randomBytes(32).toString('hex'),
      GOOGLE_AUTH_URL: `${home}/door/in`,
      GOOGLE_TOKEN_URL: `${DOOR}/token`,
    };
  const shared = {
    NODE_ENV: 'production',
    HOST: '127.0.0.1',
    BASE_URL: base,
    PATH: env.PATH || '',
    ...(env.TZ ? { TZ: env.TZ } : {}),
  };
  const some = (names) => Object.fromEntries(names.filter((k) => env[k]).map((k) => [k, env[k]]));
  return {
    pieces: {
      ...shared,
      PORT: '8797',
      DATA_DIR: `${dataDir}/pieces`,
      PIECES_OWNER: owner,
      GRAPH_EXPORT_TOKEN: secrets.piecesExport,
      GRAPH_RELAY_TOKEN: secrets.piecesRelay,
      DESK_TOKEN: secrets.piecesDesk,
      ...some(['FILES_MAX_MB', 'FILES_TOTAL_MB', 'FILES_KEEP_FREE_MB']),
    },
    auth: {
      ...shared,
      PORT: '8794',
      DATA_DIR: `${dataDir}/auth`,
      OWNER_EMAILS: owner,
      SIGNIN_EMAILS: [...new Set([owner, ...list(env.HETU_PEOPLE)])].join(','),
      // No COOKIE_DOMAIN: the sign-in cookie goes to this one address only. Its name isn't the live Hetu's, whose cookie reaches every home.test address.
      SESSION_COOKIE: 'hetu_own_session',
      APP_HETU_EMAILS: owner,
      APP_HETU_HOSTS: host,
      APP_HETU_RESOURCES: `${base}/mcp`,
      ADMIN_TOKEN: secrets.admin,
      PIECES_URL: PIECES,
      PIECES_DESK_TOKEN: secrets.piecesDesk,
      SHELF_FROM: env.SHELF_FROM || 'off', // no address of Hetu's makers unless the owner chose it
      ...some([
        'GOOGLE_CLIENT_ID',
        'GOOGLE_CLIENT_SECRET',
        'GOOGLE_AUTH_URL',
        'GOOGLE_TOKEN_URL',
        'ALERT_WEBHOOK_URL',
        'AI_MODEL',
        'AI_RUNS_PER_DAY',
        'STORAGE_GB',
        'OWN_BOARDS',
        'INVITES_PER_DAY',
        'GMAIL_CLIENT_ID',
        'GMAIL_CLIENT_SECRET',
        'APPS_SOCKET',
        'SOURCE_URL',
      ]),
    },
    graph: {
      ...shared,
      PORT: '8792',
      DATA_DIR: `${dataDir}/graph`,
      ALLOWED_EMAILS: owner,
      GRAPH_TOKEN: secrets.graph,
      AUTH_ISSUER: base,
      AUTH_JWKS_URL: `${AUTH}/.well-known/jwks.json`,
      PUBLIC_HOSTS: host,
      LEGACY_OAUTH: '0',
      AUTH_ADMIN_URL: AUTH,
      AUTH_ADMIN_TOKEN: secrets.admin,
      PIECES_URL: PIECES,
      PIECES_TOKEN: secrets.piecesExport,
      PIECES_RELAY_TOKEN: secrets.piecesRelay,
      ...some(['SYNC_MINUTES', 'BOARD_PROMPTS']),
    },
  };
}

/** What the pages say about signing in, and what they say at home, where there's no Google (door.js). A test finds each of them in the code. */
export const AT_HOME = [
  [
    '<p>Sign in with Google again to go on.</p>',
    '<p>Sign in again to go on. That takes a new code from your terminal.</p>',
  ],
  [
    'For the first one, sign in with Google again.',
    'For the first one, sign in again with a new code from your terminal.',
  ],
  [
    'Sign in with Google in the window that opened.',
    'Sign in with a new code from your terminal, in the window that opened.',
  ],
  [
    ' Google opens in its own window, and what you’re doing stays here.',
    ' That opens in its own window, and what you’re doing stays here.',
  ],
  [' You go to Google first and come back here.', ' You sign in again first and come back here.'],
  [
    'Until you add one, a Google sign-in is asked for before risky steps',
    'Until you add one, a new code from your terminal is asked for before risky steps',
  ],
  [
    'Remove your only passkey? A Google sign-in is enough then.',
    'Remove your only passkey? A code from your terminal is enough then.',
  ],
  ['Sign in with Google', 'Sign in'],
];

/**
 * A file of Hetu's with the owner's name where Fran's stands, and this Hetu's address where the live one's does. The live Hetu's texts say
 * both, so they're changed in the copy that runs here (start.js) and new texts need nothing. An https address stays: it's
 * compared with, and the client on a computer starts from it.
 */
export const theirs = (text, name, host, home = false) =>
  (home ? AT_HOME.reduce((t, [from, to]) => t.replaceAll(from, () => to), text) : text)
    .replace(/\bFran\b/g, () => name)
    .replace(/(?<![\w./@-])(hetu\.)?home\.test\b/g, () => host);

/** Who may say in X-Forwarded-For where a visitor is from. At home nobody stands in front, so nobody may. */
const BELIEVED = `  ${['127.0.0.0/8', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '100.64.0.0/10', 'fc00::/7'].map((x) => `set_real_ip_from ${x};`).join('\n  ')}
  real_ip_header X-Forwarded-For;
`;

/** At home, any other name that leads here goes to the one address, so no website can pass for it by pointing its own name to this computer. */
const ELSEWHERE = (home) => `server {
  listen 8080 default_server;
  server_name _;
  location = /healthz { proxy_pass http://127.0.0.1:8792; }
  location / { return 302 ${home}/; }
}
`;

/**
 * nginx's whole configuration, made from the live site's own files, so what's closed there (/admin/, /verify) and every limit is the same here.
 * What answers https in front (Caddy, or a container host) says who is asking in X-Forwarded-For. It's believed only from a private address.
 */
export function nginxFrom(site, proxy, host, home = '') {
  const swap = (text, from, to) => {
    if (!from.test(text)) throw new Error(`nginx-hetu.conf has changed: ${from} isn’t in it any more`);
    return text.replace(from, to);
  };
  let s = swap(site, /^\s*listen 80;\n/m, '    listen 8080;\n');
  s = swap(s, /^\s*listen \[::\]:80;\n/m, '');
  s = swap(s, /(location \^~ \/i\/ \{\n)/, '$1        error_log /dev/null;\n'); // a guest's address is their key
  s = swap(s, /server_name [^;]+;/, `server_name ${host};`);
  s = swap(s, /include \/etc\/nginx\/snippets\/hetu-proxy\.conf;/, '$&').replaceAll(
    '/etc/nginx/snippets/hetu-proxy.conf',
    '/tmp/nginx/proxy.conf',
  );
  if (home)
    s = swap(
      s,
      /(\n {4}# -+ the graph -+\n)/,
      `\n    location /door/ { limit_req zone=hetuauth burst=30 nodelay; proxy_pass ${DOOR}; include /tmp/nginx/proxy.conf; }\n$1`,
    );
  return {
    proxy: swap(proxy, /X-Forwarded-Proto \$scheme/, `X-Forwarded-Proto ${home ? 'http' : 'https'}`),
    main: `worker_processes 1;
pid /tmp/nginx/pid;
error_log /dev/stderr warn;
events { worker_connections 1024; }
http {
  access_log off;
  server_tokens off;
  client_body_temp_path /tmp/nginx/body;
  proxy_temp_path /tmp/nginx/proxy;
  proxy_max_temp_file_size 0; # /tmp is memory: a large download goes through as it's read
  fastcgi_temp_path /tmp/nginx/fastcgi;
  uwsgi_temp_path /tmp/nginx/uwsgi;
  scgi_temp_path /tmp/nginx/scgi;
${home ? '' : BELIEVED}${home ? ELSEWHERE(home) : ''}${s}
}
`,
  };
}
