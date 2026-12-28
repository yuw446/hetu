// What this program may be started with: nothing. A switch such as --remote-debugging-port or --user-data-dir would hand the signed-in page, or the
// pass kept for it, to whoever started it, so the program ends before it reads anything (main.js).
export const SWITCHES = [
  'remote-debugging-port',
  'remote-debugging-pipe',
  'remote-debugging-address',
  'remote-allow-origins',
  'user-data-dir',
  'load-extension',
  'disable-extensions-except',
  'proxy-server',
  'proxy-pac-url',
  'proxy-auto-detect',
  'host-resolver-rules',
  'host-rules',
  'ignore-certificate-errors',
  'ignore-certificate-errors-spki-list',
  'allow-running-insecure-content',
  'disable-web-security',
  'no-sandbox',
  'disable-site-isolation-trials',
  'js-flags',
  'inspect',
  'inspect-brk',
  'log-net-log',
  'auth-server-allowlist',
];

/** The first argument it doesn't know, or ''. packaged: whether it's the built app. here: the app's folder, which `electron .` names. has(switch): whether Chromium has it from elsewhere. */
export function unknown(argv, { packaged, here, resolve = (x) => x, has = () => false }) {
  const rest = argv.slice(1);
  if (!packaged && rest.length && resolve(rest[0]) === here) rest.shift();
  return rest.find((a) => !/^-psn_\d+_\d+$/.test(a)) ?? (SWITCHES.find(has) || ''); // -psn_: older macOS adds it when an app is opened from the Finder
}
