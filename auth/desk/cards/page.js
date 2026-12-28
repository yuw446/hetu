// A Browser card: the web page itself, in a frame on the board. Many sites don't let others show
// them; the card says so then, and opens the page in a tab, or in the browser of the owner's own computer (browser.js). src/cards/pages.js finds out which, and puts the frame around the page.
import { api } from '../shared/api.js';
import { addressOf, shown } from './browser-rules.js';
import { watchLeads } from './page-leads.js';
import { makeSteady } from './steady.js';
import { safe, keyboard } from '../settings/safe.js';

const WAIT = 2500; // ms to wait for what the site says, before its page is shown anyway
const host = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};
const WHY = {
  refuses: (h) => `${h} doesn’t let other sites show its pages.`,
  http: (h) => `${h} isn’t secured with https, so it can’t be shown here.`,
  private: (h) => `${h} is on a private network, so Hetu can’t check it.`,
  missing: (h) => `There’s no site at ${h}. Check the address.`,
  port: (h) => `${h} uses an unusual port, so it can’t be shown here.`,
  here: () => 'Hetu and the apps it signs you in to can’t be shown in this card.',
};

/** h: the desk's helpers. pane(id), set(id, change): keep something with the card. who(): who is signed in.
 *  far(): makes the cards of a browser on the owner's computer (browser.js). */
export function makePage(h, { pane, set, who, far }) {
  const { el, fill, iconButton } = h,
    views = new Map(),
    place = () => `hetu-desk:pages:${who()}`;
  // The pages this person opened in these cards on this device: card id → address. An address can carry something out, so one that
  // came with a card an agent or somebody else made waits for a press.
  const kept = () => {
    try {
      return JSON.parse(localStorage.getItem(place())) || {};
    } catch {
      return {};
    }
  };
  function keep(id, url) {
    const all = kept();
    delete all[id];
    if (url) all[id] = url;
    try {
      localStorage.setItem(place(), JSON.stringify(Object.fromEntries(Object.entries(all).slice(-200))));
    } catch {}
  }

  // Cards whose page is open in the browser of a computer. Kept through a reload of the desk, as the page there is.
  const FAR = 'hetu-desk:far',
    away = () => {
      try {
        return JSON.parse(sessionStorage.getItem(FAR)) || [];
      } catch {
        return [];
      }
    };
  const setAway = (id, on) => {
    try {
      sessionStorage.setItem(FAR, JSON.stringify([...away().filter((x) => x !== id), ...(on ? [id] : [])]));
    } catch {}
  };
  let made = null,
    browsers = null;
  const browser = () =>
    (made ||= far().then(
      (b) => (browsers = b),
      (e) => {
        made = null;
        throw e;
      },
    ));

  /** The card, with whichever of the two its page is in. */
  function view(p) {
    const box = el('div', { class: 'web-card' }),
      here = () => {
        setAway(p.id, false);
        box.replaceChildren(framed(pane(p.id) || p, there));
      };
    async function there(start) {
      const b = await browser();
      views.get(p.id)?.end();
      setAway(p.id, true);
      box.replaceChildren(b.view(pane(p.id) || p, { start, done: here }));
    }
    if (away().includes(p.id)) there('').catch(here);
    else here();
    return box;
  }
  /** there(address): open it in the browser of a computer instead. */
  function framed(p, there) {
    views.get(p.id)?.end();
    const id = p.id,
      last = () => (pane(id) || p).url || '';
    let state = 'off',
      why = '',
      on = '',
      problem = '',
      turn = 0,
      frame = null,
      unwatch = null,
      other = '', // the other site that the page led to
      seen = false;
    const steady = makeSteady();
    const note = el('div', { class: 'card-off' }),
      screen = el('div', { class: 'card-look full web-page' }, note);
    const again = iconButton('reload', 'Load the page again', () => open(last()));
    const where = el('input', {
      type: 'text',
      inputmode: 'url',
      enterkeyhint: 'go',
      autocapitalize: 'off',
      autocomplete: 'off',
      spellcheck: 'false',
      'aria-label': 'Address',
      placeholder: 'Address',
      maxlength: '2000',
    });
    const form = el(
      'form',
      {
        class: 'web-where',
        onsubmit: (e) => {
          e.preventDefault();
          visit(where.value);
        },
      },
      where,
    );
    const tab = () => window.open(last(), '_blank', 'noopener,noreferrer');
    const move = () =>
      there(last()).catch(() => {
        problem = 'That didn’t work. Try again.';
        draw();
      });
    const mac = iconButton('laptop', 'Open on your computer', move);
    const out = iconButton('open', 'Open in a new tab', tab, { class: 'icon web-out' }),
      off = iconButton('power', 'Close the page', () => {
        keep(id, '');
        stop();
        draw();
      });
    const root = el(
      'div',
      { class: 'card-root' },
      screen,
      el('div', { class: 'card-bar web-bar' }, again, form, mac, out, off),
    );

    function stop() {
      turn++;
      unwatch?.();
      unwatch = null;
      frame?.remove();
      frame = null;
      state = 'off';
      why = on = problem = other = '';
    }
    function visit(text) {
      if (!text.trim()) {
        where.focus();
        return;
      }
      const url = addressOf(text);
      if (!url) {
        stop();
        state = 'no';
        problem = 'That isn’t a web address. One looks like theblessingtree.live.';
        draw();
        return;
      }
      set(id, { url });
      where.blur();
      open(url);
    }
    async function open(url, { itself = false } = {}) {
      stop();
      keep(id, url);
      if (safe.on() && !itself) safe.agree(`page ${id}`, { code: url, name: host(url) });
      state = 'opening';
      draw();
      const mine = ++turn,
        asked = api('/desk/api/page', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ url }),
        })
          .then(async (r) =>
            r.ok ? r.json() : { problem: (await r.json().catch(() => ({}))).error || 'That didn’t work. Try again.' },
          )
          .catch(() => ({ problem: 'You’re offline, so the page can’t be reached.' }));
      const show = (to = '') => {
        if (turn !== mine || frame) return;
        frame = el('iframe', {
          src: `/desk/page?u=${encodeURIComponent(url)}${to ? `&to=${encodeURIComponent(to)}` : ''}`,
          title: host(url),
          onload: () => {
            if (turn === mine && state === 'opening') {
              state = 'on';
              draw();
            }
          },
        });
        keyboard.page(frame, {
          stop: () => {
            stop();
            state = 'no';
            problem = 'This page kept taking the keyboard, so it was closed.';
            draw();
          },
          out: () => {
            stop();
            draw();
          },
          back: () => {
            if (turn === mine + 1 && views.has(id)) open(url, { itself: true });
          },
        });
        screen.append(frame);
        unwatch = watchLeads(frame, (host) => {
          if (turn !== mine) return;
          const far = on;
          stop();
          state = 'leads';
          other = host;
          on = far;
          draw();
        });
        draw();
      };
      const late = setTimeout(() => show(), WAIT),
        r = await asked;
      clearTimeout(late);
      if (turn !== mine) return;
      if (r.problem || r.shows === false) {
        stop();
        state = 'no';
        why = r.why || '';
        on = r.far || '';
        problem = r.problem || '';
        draw();
      } else {
        on = r.far || ''; // the site didn't say whether it may be shown: if it stays white, it can open there
        show(r.to);
        draw();
      }
    }

    /** Where to go from a page that led to another site. It comes up under their finger, so a press counts only once it was there for a moment. */
    function ways(h1) {
      const go = other
          ? el(
              'button',
              { type: 'button', class: 'card-go', onclick: steady.press('go', () => visit(`https://${other}/`)) },
              'Open it',
            )
          : null,
        back = el('button', { type: 'button', onclick: steady.press('back', () => open(last())) }, `Back to ${h1}`);
      steady.drawn([]);
      requestAnimationFrame(() => steady.drawn([...(go ? [['go', go]] : []), ['back', back]]));
      return el('div', { class: 'web-ways', onkeydown: steady.held }, back, go);
    }
    function draw() {
      const url = last(),
        h1 = host(url);
      note.hidden = state === 'on' || (state === 'opening' && !!frame);
      if (!note.hidden) {
        const words =
          problem ||
          (state === 'no'
            ? on
              ? `${h1} can’t be shown in a frame. It can open in the browser on ${on}, without your sign-ins. What you type there passes through your Hetu, so don’t use it for your bank.`
              : (WHY[why] || WHY.refuses)(h1)
            : state === 'leads'
              ? other
                ? `This page leads to ${other}. From here only that site’s first page can open.`
                : 'This page leads to something that isn’t a web page, so it stays closed.'
              : state === 'opening'
                ? `Opening ${h1}…`
                : url || 'Type an address below.');
        if (note.dataset.says !== state + words) {
          note.dataset.says = state + words;
          // An address that waits for a press shows whole, and its site stands out. So does one a page leads to.
          const site = state === 'off' && url ? new URL(url).host : state === 'leads' ? other : '',
            cut = site ? words.indexOf(site) : -1,
            end = cut + site.length;
          fill(
            note,
            el(
              'p',
              { role: 'status', class: 'web-says' },
              ...(cut < 0 ? [words] : [words.slice(0, cut), el('b', {}, site), words.slice(end)]),
            ),
            state === 'off' && url
              ? iconButton('globe', `Open ${h1}`, () => open(url), { class: 'icon card-start' })
              : state === 'leads'
                ? ways(h1)
                : on
                  ? el('button', { type: 'button', class: 'card-go', onclick: move }, `Open on ${on}`)
                  : state === 'no' && !problem && ['refuses', 'http', 'private', 'port'].includes(why)
                    ? el('button', { type: 'button', class: 'card-go', onclick: tab }, 'Open in a new tab')
                    : null,
          );
        }
      }
      again.disabled = !url || state === 'opening';
      mac.hidden = !on || state !== 'on';
      if (on) mac.setAttribute('aria-label', (mac.title = `Open on ${on}`));
      out.disabled = !url;
      off.disabled = !['on', 'opening'].includes(state);
      form.setAttribute('aria-busy', String(state === 'opening'));
      if (document.activeElement !== where) where.value = shown(url);
    }
    where.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        where.value = '';
        where.blur();
      }
    });
    where.addEventListener('focus', () => {
      where.value = last();
      where.select();
    });
    where.addEventListener('blur', draw);

    // A page opens once its card is in sight, so a board full of them opens only what's looked at. In safe mode only what was opened in this tab.
    const sight = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting || seen) return;
      seen = true;
      sight.disconnect();
      if (last() && kept()[id] === last() && state === 'off' && safe.may(`page ${id}`, { code: last() }))
        open(last(), { itself: true });
    });
    sight.observe(screen);
    views.set(id, {
      end: () => {
        turn++;
        unwatch?.();
        sight.disconnect();
        views.delete(id);
      },
    });
    draw();
    return root;
  }
  return {
    view,
    /** Only these cards are still on the board. */
    keep(ids) {
      for (const [id, v] of views) if (!ids.has(id)) v.end();
      browsers?.keep(ids);
    },
    /** What its outlets give: what was taken from the page (browser-take.js). */
    textOf: (id) => browsers?.textOf(id) ?? '',
    stillOf: (id) => browsers?.stillOf(id) ?? null,
    /** Its card was closed. */
    remove(id) {
      keep(id, '');
      if (away().includes(id) || browsers?.has(id)) {
        setAway(id, false);
        browser().then(
          (b) => b.remove(id),
          () => {},
        );
      }
    },
  };
}
