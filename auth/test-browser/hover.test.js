// Whatever can be pressed answers the mouse (guide/hover.css, shared/hover.css): each control of the main places is drawn as if the mouse were on it, and something must change.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDesk } from './open.js';
import { card, tab } from './use.js';

const PRESSED =
  'button, a[href], select, textarea, summary, input:not([type="range"], [type="file"]), [role="tab"], [role="menuitem"], [role="switch"]';

/** Run in the page: what can be pressed now, one of each look. What's chosen of several has no answer, since a press on it does nothing, and a corner to resize by
    has the arrows that the mouse turns into. */
const list = (pressed) => {
  const seen = new Set();
  // A search field has no edge of its own: the box round it answers.
  const all = [...document.querySelectorAll(pressed)].map((n) => n.closest('.search-box') || n);
  globalThis.tried = all.filter((n) => {
    const { width } = n.getBoundingClientRect(),
      sign = `${n.parentElement.className}>${n.localName}.${n.className}`;
    if (width < 3 || seen.has(sign) || n.disabled || !n.checkVisibility({ visibilityProperty: true })) return false;
    if (
      /resize/.test(getComputedStyle(n).cursor) ||
      n.matches('[aria-current], [aria-selected="true"], [aria-checked="true"][role="radio"]')
    )
      return false;
    // The choice of a cell lies over it unseen: the cell answers. What was just focused or hovered has its look already.
    if (n.matches(':hover, :focus') || getComputedStyle(n).opacity === '0') return false;
    return seen.add(sign);
  });
  return globalThis.tried.length;
};
/** Run on one of them: how it, what's in it, and what belongs to it look now. */
function look() {
  const all = [this, ...this.querySelectorAll('*')];
  for (const a of this.getAnimations({ subtree: true })) if (a instanceof CSSTransition) a.finish();
  return all
    .flatMap((n) => [getComputedStyle(n), getComputedStyle(n, '::before'), getComputedStyle(n, '::after')])
    .map((c) =>
      [
        c.backgroundColor,
        c.color,
        c.borderTopColor,
        c.outlineStyle,
        c.boxShadow,
        c.opacity,
        c.textDecoration,
        c.textDecorationThickness,
        c.transform,
      ].join(),
    )
    .join(';');
}

/** The names of those in view that stay as they are under the mouse. */
async function silent(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  await cdp.send('DOM.getDocument', { depth: 0 });
  const count = await page.evaluate(list, PRESSED),
    found = [];
  for (let i = 0; i < count; i++) {
    const { objectId } = (await cdp.send('Runtime.evaluate', { expression: `tried[${i}]` })).result,
      call = async (f) =>
        (await cdp.send('Runtime.callFunctionOn', { objectId, functionDeclaration: String(f), returnByValue: true }))
          .result.value,
      { nodeId } = await cdp.send('DOM.requestNode', { objectId }),
      rest = await call(look);
    await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['hover'] });
    const same = (await call(look)) === rest;
    // One that was drawn anew meanwhile isn't on the page any more.
    if (
      same &&
      (await call(function there() {
        return this.isConnected;
      }))
    )
      found.push(
        await call(function name() {
          return `${this.localName}.${this.className} “${(this.getAttribute('aria-label') || this.innerText || '').slice(0, 40)}”`;
        }),
      );
    await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
  }
  await cdp.detach();
  assert.ok(count > 5, `only ${count} things to press were found`);
  return found;
}

test('everything that can be pressed answers the mouse', async (t) => {
  const panes = [
    { id: 'level', app: 'slider', value: 0.4, x: 0, y: 0, w: 288, h: 168 },
    { id: 'wave', app: 'wave', x: 400, y: 0, w: 288, h: 216 },
    { id: 'ask', app: 'ai', x: 0, y: 300, w: 480, h: 300 },
  ];
  const { page } = await openDesk(t, [['own', 'Mine', { panes }]], {
    ai: 1,
    passkey: true,
    viewport: { width: 1280, height: 860 },
  });
  await tab(page, 'own').click();
  await card(page, 'ask').waitFor();
  const places = {
    'the board': () => page.waitForTimeout(500),
    'the Hetu menu': () => page.locator('.mark').first().click(),
    'the + panel': () => page.locator('.add').first().click(),
    'a card’s menu': () => card(page, 'level').locator('.pane-bar').click({ button: 'right' }),
    Access: () => page.locator('.board-access').click(),
    'its chat': () => card(page, 'level').locator('[data-act="talk"]').click(),
    Settings: async () => {
      await page.locator('.mark').first().click();
      await page.locator('.menu').getByText('Settings…').click();
    },
  };
  for (const [name, open] of Object.entries(places)) {
    await open();
    await page.mouse.move(640, 855);
    await page.waitForTimeout(500);
    assert.deepEqual(await silent(page), [], `in ${name}`);
    if (name !== 'Settings') await page.keyboard.press('Escape');
  }
  const pages = page.locator('dialog[open] .win-item:not([aria-haspopup])');
  for (let i = 0; i < (await pages.count()); i++) {
    const name = (await pages.nth(i).innerText()).split('\n')[0];
    await pages.nth(i).click();
    await page.mouse.move(640, 855);
    await page.waitForTimeout(250);
    assert.deepEqual(await silent(page), [], `on the page ${name} of Settings`);
  }
});
