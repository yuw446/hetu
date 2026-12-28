// The quick view of a link (desk/notes/quick-look.js): what opens beside it when the mouse rests on it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ME, openDesk } from './open.js';
import { makeLocks } from '../src/boards/locks.js';
import { tab } from './use.js';

const VIEW = '.quick:not(.fading)';
/** A link on the page, over the board. */
const link = (page, id, href) =>
  page.evaluate(
    ([id, href]) => {
      const a = Object.assign(document.createElement('a'), { id, href, textContent: 'a link' });
      a.style.cssText = `position: fixed; z-index: 60; left: 600px; top: ${300 + document.querySelectorAll('.try').length * 30}px`;
      a.className = 'try';
      document.body.append(a);
    },
    [id, href],
  );
const rest = async (page, id) => {
  await page.mouse.move(1200, 850);
  await page.locator(VIEW).waitFor({ state: 'detached' });
  await page.locator(`#${id}`).hover();
  await page.locator(VIEW).waitFor();
  return page.locator(VIEW).innerText();
};

test('a link shows what it leads to while the mouse rests on it: a card as it looks, one on another board where it is, a board from above', async (t) => {
  const timer = (id, x) => ({ id, app: 'timer', x, y: 0, w: 312, h: 216 });
  const { page, errors } = await openDesk(
    t,
    [
      ['one', 'First', { panes: [timer('p-here', 0)] }],
      ['two', 'Second', { panes: [timer('p-there', 0), timer('p-shut', 400)] }],
    ],
    {
      seed: (db, desk) =>
        makeLocks({ db, boards: desk }) &&
        db.prepare('INSERT INTO desk_sensitive (email, card, at) VALUES (?, ?, 1)').run(ME, 'p-shut'),
    },
  );
  await tab(page, 'one').click();
  await page.locator('.pane[data-id="p-here"] .card-root').waitFor();
  for (const [id, href] of Object.entries({
    here: '/?card=p-here',
    there: '/?card=p-there',
    shut: '/?card=p-shut',
    board: '/?board=two',
    gone: '/?card=p-gone',
    away: 'https://example.com/',
  }))
    await link(page, id, href);

  await rest(page, 'here');
  assert.equal(await page.locator(`${VIEW} .quick-pic > img`).count(), 1, 'a picture of the card');
  assert.match(await rest(page, 'there'), /on Second/);
  assert.equal(await page.locator(`${VIEW} .lit`).getAttribute('data-id'), 'p-there');
  assert.match(await rest(page, 'board'), /Second\s+Board · 2 cards/);
  assert.equal(await page.locator(`${VIEW} .board-map .card`).count(), 2);
  assert.match(await rest(page, 'shut'), /A sensitive card/);
  assert.equal(await page.locator(`${VIEW} .quick-pic`).count(), 0, 'nothing of a sensitive card');
  for (const id of ['gone', 'away']) {
    await page.mouse.move(1200, 850);
    await page.locator(VIEW).waitFor({ state: 'detached' });
    await page.locator(`#${id}`).hover();
    await new Promise((r) => {
      setTimeout(r, 900);
    });
    assert.equal(await page.locator(VIEW).count(), 0, id);
  }
  await rest(page, 'there');
  await page.locator('#there').click();
  await page.locator('.pane[data-id="p-there"]').waitFor();
  assert.equal(await page.locator(VIEW).count(), 0, 'a press goes there, and the view is gone');
  assert.deepEqual(errors, []);
});

test('a stack shows where it is, never a picture, since a sensitive card can be on its front', async (t) => {
  const { page, errors } = await openDesk(
    t,
    [
      [
        'one',
        'First',
        {
          panes: [
            { id: 'p-pile', app: 'folder', x: 0, y: 0, w: 336, h: 264 },
            ...['p-a', 'p-b'].map((id, n) => ({
              id,
              app: 'timer',
              x: n * 336,
              y: 0,
              w: 312,
              h: 216,
              folder: 'p-pile',
            })),
          ],
        },
      ],
    ],
    {
      seed: (db, desk) =>
        makeLocks({ db, boards: desk }) &&
        db.prepare('INSERT INTO desk_sensitive (email, card, at) VALUES (?, ?, 1)').run(ME, 'p-a'),
    },
  );
  await tab(page, 'one').click();
  await page.locator('.pane[data-id="p-a"] .card-root').waitFor();
  await link(page, 'pile', '/?card=p-pile');
  await rest(page, 'pile');
  assert.equal(await page.locator(`${VIEW} .quick-pic > img`).count(), 0);
  assert.equal(await page.locator(`${VIEW} .lit`).getAttribute('data-id'), 'p-pile');
  assert.deepEqual(errors, []);
});

test('a card’s picture that unpacks to more than a picture of a card can be isn’t shown', async (t) => {
  const { page, errors } = await openDesk(t, [
    ['one', 'First', { panes: [{ id: 'p-a', app: 'timer', x: 0, y: 0, w: 312, h: 216 }] }],
  ]);
  await tab(page, 'one').click();
  await page.locator('.pane[data-id="p-a"] .card-root').waitFor();
  await link(page, 'try', '#');
  /** The view of a card that answers with a picture this wide: how many pictures are in it, and how many maps. */
  const shown = (wide) =>
    page.evaluate(async (w) => {
      const desk = performance
          .getEntriesByType('resource')
          .map((r) => r.name)
          .find((n) => /\/desk\/v\/[^/]+\/desk\.js/.test(n)),
        { makeQuickLook } = await import(desk.replace('desk.js', 'notes/quick-look.js')),
        { icon } = await import(desk.replace('desk.js', 'shared/icons.js'));
      const el = (tag, { class: cls = '', style, ...at } = {}, ...kids) => {
        const n = document.createElement(tag);
        n.className = cls;
        for (const [k, v] of Object.entries(at)) n.setAttribute(k, v);
        n.append(...kids.flat().filter(Boolean));
        return n;
      };
      const pane = { id: 'p-a', app: 'timer', x: 0, y: 0, w: 312, h: 216 },
        src = Object.assign(document.createElement('canvas'), { width: w, height: 4 }).toDataURL();
      const q = makeQuickLook(
        { el, icon, fill: (n, ...kids) => n.replaceChildren(...kids.flat().filter(Boolean)) },
        {
          place: () => ({ pane, board: { name: 'First', layout: { panes: [pane], cables: [] } } }),
          look: () => ({ title: 'A card', icon: 'timer', accent: '' }),
          closed: () => false,
          picture: async () => src,
        },
      );
      const node = document.querySelector('#try'),
        thing = { id: 'desk:card:p-a', label: 'A card', icon: 'timer', says: '' };
      q.over(node, () => ({ things: [thing], what: () => 'Card' }), { hold: true }).first(
        new PointerEvent('pointerdown', { pointerType: 'touch', isPrimary: true }),
      );
      for (let n = 0; n < 60 && !document.querySelector('.quick:not(.fading)'); n++)
        await new Promise((go) => {
          setTimeout(go, 50);
        });
      const has = (x) => document.querySelectorAll(`.quick:not(.fading) ${x}`).length,
        answer = [has('.quick-pic > img'), has('.board-map')];
      q.shut();
      return answer;
    }, wide);
  assert.deepEqual(await shown(4096), [1, 0]);
  assert.deepEqual(await shown(4097), [0, 1], 'where the card is, instead');
  assert.deepEqual(errors, []);
});
