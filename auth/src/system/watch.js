// A small script written into the desk's page, which looks after its start. If one of the desk's files doesn't arrive,
// nothing on the desk runs, so nothing in it could say so. This waits a moment, asks for the missing files again, and
// loads the page once they're here. If they stop coming, or the desk's own code stops, it says so on the loading screen
// (loading.js). desk/desk.js marks a good start.
//
// It asks for the files itself because Safari remembers one that was refused: loading the page again, by hand too, leaves
// it missing. The board without a sign-in may not ask for anything (open.js), so there the page is only loaded again.
import crypto from 'node:crypto';

const SCRIPT = `(() => {
  // What's on their boards, asked for before the scripts are here (desk/desk.js reads it). Read to its end here, so its time limit can't
  // cut it off while the scripts are still coming.
  if (!document.documentElement.hasAttribute('data-open')) { window.hetuState = fetch('/desk/api/state', { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20000) }).then(async (r) => new Response(await r.text(), { status: r.status })); window.hetuState.catch(() => {}); }
  const KEY = 'hetu-start-tries', WAITS = [3000, 6000, 9000], page = document.documentElement, missing = new Set();
  const started = () => page.hasAttribute('data-started');
  let busy = false;
  const say = (text, failed) => {
    const box = document.getElementById('loading');
    if (!box) return;
    box.querySelector('[role="status"]').textContent = text;
    box.classList.toggle('failed', failed); box.classList.toggle('again', !failed);
  };
  const pages = (n) => { try { const had = Number(sessionStorage.getItem(KEY)) || 0; if (n !== undefined) sessionStorage.setItem(KEY, String(n)); return had; } catch { return 99; } };
  const files = () => (missing.size ? [...missing] : [...document.querySelectorAll('link[href*="/desk/v/"]')].map((l) => l.href));
  const fresh = async (url) => { try { const r = await fetch(url, { cache: 'reload' }); await r.arrayBuffer(); if (r.ok) missing.delete(url); return r.ok; } catch { return false; } };
  const wait = (ms) => new Promise((go) => setTimeout(go, ms));
  const again = async (waits) => {
    if (busy || started()) return;
    busy = true; page.setAttribute('data-again', '');
    // Gives up after as many rounds as waits with nothing new: a busy server lets a few files through at a time.
    if (pages() < 3) for (let idle = 0, rounds = 1; idle < waits.length; rounds++) {
      say('Some of Hetu’s files didn’t arrive. Trying again…', false);
      await wait(waits[idle]);
      const before = missing.size;
      if (page.hasAttribute('data-open') || (await Promise.all(files().map(fresh))).every(Boolean)) {
        pages(pages() + 1);
        if (rounds > 1) await wait(6000);   // still busy: leave room for the page itself
        location.reload(); return;
      }
      idle = missing.size < before ? 0 : idle + 1;
    }
    pages(0); busy = false;
    say('Some of Hetu’s files didn’t arrive' + (missing.size ? ': ' + [...missing].map((u) => u.split('/').pop()).join(', ') : '') + '.', true);
  };
  addEventListener('error', (e) => {
    const t = e.target;
    if (started()) return;
    if (t && (t.tagName === 'LINK' || t.tagName === 'SCRIPT')) {
      const url = t.href || t.src || '';
      if (!url.includes('/desk/v/')) return;
      if (t.tagName === 'LINK') missing.add(url);
      if (t.tagName === 'SCRIPT' || t.rel === 'stylesheet') again(WAITS);
    } else if (String(e.filename).includes('/desk/')) say('Hetu stopped while starting: ' + e.message, true);
  }, true);
  addEventListener('click', (e) => { if (missing.size && e.target.closest('#loading .stalled a')) { e.preventDefault(); again([0]); } });
})();`;

/** For the page's Content-Security-Policy, which allows no other script written into the page. */
export const WATCH_HASH = `'sha256-${crypto.createHash('sha256').update(SCRIPT).digest('base64')}'`;
/** Goes in the page before the files it watches. */
export const WATCH = `<script>${SCRIPT}</script>`;
