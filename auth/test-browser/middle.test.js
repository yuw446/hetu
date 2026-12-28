// Words sit in the middle of what's pressed (shared/rows.css), in every size: measured on their capitals, in a sharp window, where Chrome rounds to half pixels.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDesk } from './open.js';
import { card, tab } from './use.js';

/** Each control in view with one line of words, and how far the middle of its capitals is below its own, in px. */
const measure = () => {
  const pen = document.createElement('canvas').getContext('2d'),
    sharp = (y) => Math.round(y * devicePixelRatio) / devicePixelRatio,
    found = [];
  for (const it of document.querySelectorAll('button, .plain, .card-go, [role="tab"], [role="menuitem"]')) {
    const { top, bottom, height } = it.getBoundingClientRect();
    // On the board a card is drawn smaller, so nothing there falls on a pixel.
    if (!height || height > 44 || !it.checkVisibility({ visibilityProperty: true }) || it.closest('.pane, .port'))
      continue;
    const words = [],
      walk = document.createTreeWalker(it, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) if (walk.currentNode.data.trim()) words.push(walk.currentNode);
    // One piece of words alone: a count beside a name has a place of its own.
    if (words.length !== 1 || words[0].parentElement.closest('small')) continue;
    const [text] = words,
      look = getComputedStyle(text.parentElement),
      all = document.createRange(),
      mark = document.createElement('i'),
      line = document.createElement('span');
    all.selectNodeContents(text);
    if (all.getClientRects().length !== 1 || look.writingMode !== 'horizontal-tb') continue;
    // An empty box in the line stands on what the letters stand on.
    mark.style.cssText = 'display: inline-block; width: 0; height: 0';
    line.style.all = 'unset';
    text.replaceWith(line);
    line.append(mark, text);
    const foot = mark.getBoundingClientRect().bottom;
    line.replaceWith(text);
    pen.font = `${look.fontWeight} 1000px ${look.fontFamily}`;
    const capital = (pen.measureText('H').actualBoundingBoxAscent / 1000) * parseFloat(look.fontSize),
      under = parseFloat(getComputedStyle(it).borderBottomWidth) - parseFloat(getComputedStyle(it).borderTopWidth);
    found.push({
      words: text.data.trim(),
      of: it.className,
      size: look.fontSize,
      line: getComputedStyle(it).getPropertyValue('--lines') ? 'its own' : getComputedStyle(it).lineHeight,
      off: +(sharp(foot) - capital / 2 - (sharp(top) + sharp(bottom) - under) / 2).toFixed(2),
    });
  }
  return found;
};

for (const [name, hasTouch] of [
  ['a mouse', false],
  ['a finger', true],
])
  test(`words are in the middle of their buttons, tabs and menu rows, for ${name}`, async (t) => {
    const {
      page: first,
      browser,
      base,
    } = await openDesk(t, [['own', 'Mine', { panes: [{ id: 'level', app: 'slider', x: 0, y: 0, w: 288, h: 168 }] }]], {
      ai: 1,
      scale: 2,
      passkey: true,
      viewport: { width: 1280, height: 860 },
    });
    let page = first;
    if (hasTouch) {
      const context = await browser.newContext({
        viewport: { width: 1180, height: 820 },
        deviceScaleFactor: 2,
        hasTouch: true,
        isMobile: true,
        storageState: await first.context().storageState(),
      });
      page = await context.newPage();
      await page.goto(base);
    }
    await tab(page, 'own').click();
    await card(page, 'level').waitFor();
    const look = async (where, least) => {
      await page.waitForTimeout(350); // what slides in stands still
      const all = await page.evaluate(measure);
      assert.ok(all.length >= least, `${where}: only ${all.length} seen`);
      assert.deepEqual(
        all.filter((x) => x.line !== 'its own' && (x.line !== 'normal' || Math.abs(x.off) > 0.75)),
        [],
        `${where}: too high (off below 0), too low, or with a line height of its own; see “Words in a button” in desk/shared/README.md`,
      );
    };
    const menu = async (words) => {
      await page.locator('.mark').first().click();
      if (words) await page.locator('.menu').getByText(words).first().click();
    };
    await menu();
    await look('the Hetu menu', 8);
    await page.keyboard.press('Escape');
    await menu('Settings…');
    const win = page.locator('dialog.settings-win');
    await win.locator('#set-safe').waitFor();
    await look('Settings', 8);
    await win.locator('.win-item', { hasText: 'Modes' }).click();
    await look('Modes', 8);
    await page.keyboard.press('Escape');
    await win.waitFor({ state: 'hidden' });
    await page.locator('.add').first().click();
    await look('the + panel', 8);
    await page.keyboard.press('Escape');
    await page.locator('.board-access').click();
    await page.locator('dialog[open] .v-tab').first().waitFor();
    await look('Access', 4);
  });
