// The same app on a test copy of Hetu, for the tests: electron try/main.js --url=http://127.0.0.1:8799 [--start=/login?rd=…]. It's in no build (pack.mjs).
// --start skips the program's own signing in and lets the test copy's page do it. The browser that would open is only noted in hetuRoom.asked.
import { app } from 'electron';
import { start } from '../app.js';
const arg = (n, d) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? d,
  hetu = arg('url', 'http://127.0.0.1:8799'),
  asked = [];
if (new URL(hetu).hostname !== '127.0.0.1' || app.isPackaged) app.exit(2);
else
  globalThis.hetuRoom = {
    ...start({
      hetu,
      at: arg('start', '/'),
      dots: Number(arg('dots', '1')),
      tools: true,
      open: (u) => {
        asked.push(u);
      },
    }),
    asked,
  };
