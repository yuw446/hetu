// Two fingers never leave the whole page magnified on a tablet (desk/shared/page-size.js), also where another page has the touches.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDesk } from './open.js';
import { tab, until } from './use.js';

const TABLET = { width: 1180, height: 820 };

test('two fingers over another page’s frame don’t magnify the desk, and a page magnified for a picture goes back', async (t) => {
  const { page, errors } = await openDesk(t, [['own', 'Own', { panes: [] }]], { viewport: TABLET });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cdp.send('Emulation.setDeviceMetricsOverride', { ...TABLET, deviceScaleFactor: 1, mobile: true });
  await tab(page, 'own').click();
  const scale = () => page.evaluate(() => visualViewport.scale);
  /** A frame that says nothing about touches, like an app's. In Safari it begins afresh there, and in this browser it doesn't, so the page is made to say nothing either. */
  await page.evaluate(() => {
    const free = new CSSStyleSheet();
    free.replaceSync('* { touch-action: auto !important; }');
    document.adoptedStyleSheets.push(free);
    const f = document.createElement('iframe');
    f.srcdoc = '<p>An app';
    Object.assign(f.style, {
      position: 'fixed',
      left: '200px',
      top: '200px',
      width: '800px',
      height: '500px',
      zIndex: 9999,
    });
    document.body.append(f);
  });
  await page.waitForTimeout(500);
  const touch = (type, spread) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: spread
        ? [
            { x: 600 - spread, y: 450, id: 1 },
            { x: 600 + spread, y: 450, id: 2 },
          ]
        : [],
    });
  async function pinch() {
    await touch('touchStart', 60);
    for (let s = 80; s <= 300; s += 20) await touch('touchMove', s);
    const most = await scale();
    await touch('touchEnd');
    return most;
  }
  assert.equal(await pinch(), 1);

  // A picture of a note, opened large.
  await page.evaluate(async () => {
    document.querySelector('iframe[srcdoc]').remove();
    const at = performance.getEntriesByType('resource').find((r) => r.name.endsWith('/shared/page-size.js')).name,
      get = (f) => import(at.replace('shared/page-size.js', f));
    const [{ noteFiles }, { makeEl, fill }] = await Promise.all([get('notes/note-files.js'), get('shared/el.js')]);
    const el = makeEl((_, act) => act);
    const iconButton = (_, label, onclick, more) =>
      el('button', { type: 'button', 'aria-label': label, onclick, ...more });
    const picture = noteFiles({ el, fill, iconButton }).draw({ href: '/icon.svg', shown: true, name: 'A picture.svg' });
    document.body.append(el('div', { class: 'notes' }, picture));
    picture.querySelector('img').click();
  });
  const large = page.locator('.note-large[open]');
  await large.waitFor();
  await page.waitForTimeout(300);
  assert.ok((await pinch()) > 1.5, 'two fingers look closer at it');
  await page.waitForTimeout(600);
  assert.ok((await scale()) > 1.5, 'and it stays so');
  await page.keyboard.press('Escape');
  await until('the page is back', scale, (v) => v === 1);
  assert.equal(await large.count(), 0);
  assert.deepEqual(errors, []);
});
