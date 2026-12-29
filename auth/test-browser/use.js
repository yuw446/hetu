// What a test in the browser does with the desk, as a person would.
import assert from 'node:assert/strict';

export const tab = (page, id) => page.locator(`.tab[data-board="${id}"]`).first();
export const card = (page, id) => page.locator(`.pane[data-id="${id}"]`);
/** Wait until it holds, and say what it was if it never does. */
export async function until(what, ask, holds, ms = 6000) {
  const end = Date.now() + ms;
  for (;;) {
    const got = await ask();
    if (holds(got)) return got;
    if (Date.now() > end) assert.fail(`${what}: ${JSON.stringify(got)}`);
    await new Promise((r) => {
      setTimeout(r, 100);
    });
  }
}
/** Where it stands, once it has stood there for a moment: a board that comes back glides to its place. */
export async function atRest(at) {
  let last = '',
    same = 0;
  await until(
    'it stands still',
    async () => JSON.stringify(await at.boundingBox()),
    (x) => {
      same = x === last && x !== 'null' ? same + 1 : 0;
      last = x;
      return same > 3;
    },
  );
  return JSON.parse(last);
}
export async function drag(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 5 });
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
}
export const middle = async (at) => {
  const r = await at.boundingBox();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
};

/** Wait until something has kept its place for a while. */
export async function still(at, ms = 400) {
  for (let was = '', since = Date.now(), i = 0; i < 200; i++) {
    const now = JSON.stringify(await at.boundingBox());
    if (now !== was) [was, since] = [now, Date.now()];
    else if (Date.now() - since >= ms) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('it never came to rest');
}
