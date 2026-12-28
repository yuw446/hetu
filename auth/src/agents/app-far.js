// The way from the desk's service to the process that holds the sign-ins of connected apps (app-apart.js): one request for each step, over a socket file.
import http from 'node:http';
import { AppTrouble } from './app-net.js';

const AWAY = 'Connected apps can’t be reached just now. Try again in a moment.',
  MOST = 4 * 1024 * 1024;

/** Over the socket. Answers take(step, args, signal), as app-apart.js has it. */
export function overSocket(socketPath) {
  return (step, args, signal = null) =>
    new Promise((resolve, reject) => {
      const away = () => reject(new AppTrouble(AWAY, { away: true, lost: true })),
        body = JSON.stringify(args);
      const req = http.request(
        {
          socketPath,
          method: 'POST',
          path: `/${step}`,
          headers: { 'content-length': Buffer.byteLength(body) },
          signal,
        },
        (res) => {
          const bits = [];
          let size = 0;
          res.on('data', (c) => {
            size += c.length;
            if (size > MOST) return req.destroy();
            bits.push(c);
          });
          res.on('error', away);
          res.on('close', () => {
            if (!res.complete) away();
          });
          res.on('end', () => {
            try {
              if (res.statusCode !== 200) return away();
              resolve(JSON.parse(Buffer.concat(bits).toString('utf8')));
            } catch {
              away();
            }
          });
        },
      );
      req.setTimeout(100_000, () => req.destroy());
      req.on('error', away);
      req.end(body);
    });
}
/** In this same process, for a copy of Hetu that runs by itself, and for tests. What goes over is copied, as over the socket. */
export const inHere = (apart) => async (step, args, signal) =>
  JSON.parse(JSON.stringify(await apart.take(step, JSON.parse(JSON.stringify(args)), signal ?? undefined)));
