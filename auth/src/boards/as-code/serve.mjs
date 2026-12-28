/* Shows this folder at http://localhost:4173, on this computer only. */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const ROOT = import.meta.dirname,
  PORT = Number(process.env.PORT) || 4173,
  TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
// Only by these names: a website open in the same browser could lead a name of its own here, and read what the cards saved.
const NAMES = [`localhost:${PORT}`, `127.0.0.1:${PORT}`];
createServer(async (req, res) => {
  if (!NAMES.includes(req.headers.host)) return res.writeHead(403).end('Only for this computer');
  try {
    const at = decodeURIComponent(new URL(req.url, 'http://localhost').pathname),
      file = path.join(ROOT, at.endsWith('/') ? `${at}index.html` : at),
      type = TYPES[path.extname(file)];
    if (!type || !file.startsWith(ROOT + path.sep)) throw new Error('No');
    const body = await readFile(file);
    // The last one keeps a card's code from calling another browser (WebRTC), in browsers that know it.
    res
      .writeHead(200, {
        'content-type': `${type}; charset=utf-8`,
        'cache-control': 'no-store',
        'connection-allowlist': '("http://*:*" "https://*:*")',
      })
      .end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(PORT, '127.0.0.1', () => console.log(`Open http://localhost:${PORT}`));
