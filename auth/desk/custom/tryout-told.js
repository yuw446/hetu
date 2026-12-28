// How a test of a card went (tryout.js), on its way to the server. Its pictures can be more than the server takes.

const GATE = 60_000; // characters that get through a server whose nginx has no place of its own for tests yet (deploy/nginx-hetu.conf)

/**
 * send(result): answers { refused: true } when it wasn't taken. less: smaller versions of each picture, the largest first. An agent that hears nothing takes its
 * card for broken, and no other test can begin meanwhile. So what's refused goes again with smaller pictures, then with none.
 */
export async function tellHow(send, result, less = []) {
  const refused = async (x) => !!(await send(x))?.refused;
  if (!(await refused(result))) return;
  const all = result.pictures || [],
    plain = { ...result, pictures: [] },
    room = (GATE - new Blob([JSON.stringify(plain)]).size) / (all.length || 1),
    small = all.map((x, i) => [x, ...(less[i] || [])].find((u) => u && u.length <= room)).filter(Boolean);
  if (small.length && !(await refused({ ...plain, pictures: small }))) return;
  if (!(await refused({ ...plain, no_picture: 'It was too large to send. Test at a smaller width and height.' })))
    return;
  await refused({ steps: [], pictures: [], stopped: 'The card ran, but what came out of it was too large to send.' });
}
