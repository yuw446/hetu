// Cards that stand for one thing from Invento: a type of card from a package (packages.js) that takes an item. This asks the server what each
// such card on the open board stands for, about once a minute, and is the only window where a card is given one.
//
// The card's code gets what's in `item`, by way of made.js. The photo and the address in Invento stay with this page.
import { guardDialog } from '../shared/leaf.js';
import { found, inOrder } from './items-rules.js';
import { fadeAway } from '../shared/fading.js';
import { showWindow, startIn } from '../shared/typing.js';

const EVERY = 60_000,
  AGAIN = 10_000; // ms between looks, and after one that failed
const call = async (path, method = 'GET', body) => {
  try {
    const r = await fetch(`/desk/api${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000),
    });
    const j = await r.json().catch(() => ({}));
    return { ...j, ok: r.ok, error: r.ok ? '' : j.error || 'That didn’t work. Try again in a moment.' };
  } catch {
    return { ok: false, error: 'You seem to be offline.' };
  }
};
const escaped = (s) => s.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
/** A number with this unit in a text, when there's just one: "12 V, 5 A" has 12 for V. */
export function inWords(text, unit) {
  if (!unit) return null;
  const all = new Set(
    [
      ...String(text).matchAll(
        new RegExp(`(?<![\\d.,])(\\d+(?:\\.\\d+)?)\\s?${escaped(unit)}(?![\\p{L}\\p{N}])`, 'gu'),
      ),
    ].map((m) => Number(m[1])),
  );
  return all.size === 1 ? [...all][0] : null;
}

/** h: the desk's helpers. cards(): the ids of the open board's cards that take an item. typeOf(id): that card's type, as in packages.js.
 *  into(id): the names of the cards it's plugged into. told(id): what a card stands for is known, or is another. settled(): the board is saved. */
export function makeThings(h, { cards, typeOf, told, into, settled }) {
  const { el, fill, icon, iconButton } = h,
    now = new Map(); // card → null, or { id, url, photo, item }
  let timer = 0,
    asking = null;

  function take(all) {
    for (const [id, x] of Object.entries(all))
      if (JSON.stringify(now.get(id)) !== JSON.stringify(x)) {
        now.set(id, x);
        told(id);
      }
  }
  async function ask() {
    const ids = cards();
    if (!ids.length) return true;
    const r = await call(`/things?cards=${ids.join(',')}`);
    if (r.ok) take(r.things);
    return r.ok;
  }
  const look = () =>
    (asking ??= ask().then((ok) => {
      asking = null;
      clearTimeout(timer);
      if (cards().length && !document.hidden) timer = setTimeout(look, ok ? EVERY : AGAIN);
    }));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && cards().length) look();
    else clearTimeout(timer);
  });
  /** Only these cards are still on the open board. */
  function keep() {
    const here = new Set(cards());
    for (const id of now.keys()) if (!here.has(id)) now.delete(id);
    if (!here.size) clearTimeout(timer);
    else if ([...here].some((id) => !now.has(id))) look();
  }

  const picture = (x) => {
    const none = () => el('span', { class: 'items-none' }, icon('box'));
    return el(
      'span',
      { class: 'items-thumb' },
      x.photo
        ? el('img', {
            src: x.photo,
            alt: '',
            loading: 'lazy',
            draggable: 'false',
            onerror: (e) => e.currentTarget.replaceWith(none()),
          })
        : none(),
    );
  };
  /** Choose the item a card stands for, and fill in what its type knows about it. accent: the card's colour. */
  function open(card, { accent = '', restore = document.activeElement } = {}) {
    const type = typeOf(card);
    if (!type) return;
    const was = now.get(card)?.id || '';
    let items = [],
      picked = '',
      typed = '',
      turn = 0;
    const said = el('p', { class: 'said', role: 'status' }),
      list = el('ul', { class: 'items-list' }),
      none = el('p', { class: 'card-empty' }, 'Getting them from Invento…'),
      form = el('div', { class: 'thing-facts' });
    const find = el('input', {
      type: 'search',
      'aria-label': 'Find an item',
      placeholder: 'Find an item',
      autocomplete: 'off',
      oninput: () => {
        typed = find.value;
        rows();
      },
    });
    const say = (text, bad = false) => {
      said.textContent = text;
      said.classList.toggle('bad', bad);
    };
    const go = el('button', { type: 'submit', class: 'card-go', disabled: true }, was ? 'Save' : 'Use this item');
    const drop = was
      ? el('button', { type: 'button', class: 'plain', onclick: () => send({ item: '' }) }, 'Take the item away')
      : null;
    const fields = new Map();
    const fits = (x) => x.tags.some((t) => type.fits.some((f) => f.toLowerCase() === t.toLowerCase()));

    function rows() {
      const all = inOrder(items).filter((x) => found(x, typed)),
        some = [
          ...all.filter((x) => x.id === was),
          ...all.filter((x) => x.id !== was && fits(x)),
          ...all.filter((x) => x.id !== was && !fits(x)),
        ];
      fill(
        list,
        some.map((x) =>
          el(
            'li',
            {},
            el(
              'label',
              { class: 'items-row' },
              el('input', {
                type: 'radio',
                name: 'thing',
                value: x.id,
                checked: x.id === picked || null,
                onchange: () => choose(x.id),
              }),
              picture(x),
              el(
                'span',
                { class: 'items-what' },
                el('span', { title: x.name }, x.name),
                el('small', {}, [x.box_name, ...x.tags].filter(Boolean).join(' · ')),
              ),
            ),
          ),
        ),
      );
      list.hidden = !some.length;
      none.hidden = !!some.length;
      none.textContent = items.length ? 'No item fits.' : 'There’s nothing in Invento yet.';
    }
    async function choose(id) {
      const mine = ++turn,
        x = items.find((i) => i.id === id);
      picked = id;
      filled = false;
      go.disabled = true;
      say('');
      const r = await call(`/things/items/${id}`);
      if (mine !== turn) return;
      if (!r.ok) return say(r.error, true);
      fields.clear();
      const field = (f) => {
        const have = r.facts[f.name],
          guess = have === undefined && f.kind === 'number' ? inWords(`${x.name} ${x.notes}`, f.unit) : null;
        const input =
          f.kind === 'yes'
            ? el('input', { type: 'checkbox', checked: have === true || null })
            : el('input', {
                type: 'text',
                inputmode: f.kind === 'number' ? 'decimal' : null,
                maxlength: '120',
                autocomplete: 'off',
                value: String(have ?? guess ?? ''),
              });
        fields.set(f.name, { f, input });
        if (f.kind === 'yes') return el('label', { class: 'thing-yes' }, input, el('span', {}, f.label));
        return el(
          'label',
          { class: 'card-field' },
          el(
            'span',
            {},
            f.label,
            f.unit ? ` (${f.unit})` : '',
            guess === null ? null : el('small', {}, ' from its notes'),
          ),
          input,
        );
      };
      fill(
        form,
        el('h3', {}, x.name),
        type.facts.length ? el('div', { class: 'thing-fields' }, type.facts.map(field)) : null,
        el(
          'p',
          { class: 'quiet' },
          `The card’s code gets this${type.facts.length ? ', and' : ':'} the item’s name, count, box, tags and notes. Leave out what you don’t know.`,
        ),
        into(card).length
          ? el(
              'p',
              { class: 'thing-into' },
              `It’s plugged into ${new Intl.ListFormat('en').format(into(card))}, which can get any of this from it.`,
            )
          : null,
      );
      go.disabled = false;
    }
    function facts() {
      const out = {};
      for (const [name, { f, input }] of fields) {
        const text = input.value.trim();
        if (f.kind === 'yes') {
          out[name] = input.checked;
          continue;
        }
        if (f.kind === 'text' || !text) {
          out[name] = text;
          continue;
        }
        const n = Number(text.replace(/^(-?\d+),(\d{1,2})$/, '$1.$2').replaceAll(',', ''));
        if (!Number.isFinite(n)) {
          input.focus();
          say(`${f.label} should be a number.`, true);
          return null;
        }
        out[name] = n;
      }
      return out;
    }
    async function send(body) {
      for (const b of [go, drop]) if (b) b.disabled = true;
      say('Saving…');
      await settled(); // the server gives an item only to a card it knows
      const r = await call(`/things/cards/${card}`, 'PUT', body);
      for (const b of [go, drop]) if (b) b.disabled = false;
      if (!r.ok) return say(r.error, true);
      take(r.things);
      dialog.close();
      if (body.item) look(); // other cards of the same item show the new facts too
    }
    const dialog = el(
      'dialog',
      {
        class: 'connect items-choose thing-choose',
        style: accent ? { '--accent': accent } : {},
        'aria-labelledby': 'thing-title',
      },
      el(
        'form',
        {
          class: 'card-root',
          novalidate: true,
          onsubmit: (e) => {
            e.preventDefault();
            const f = picked && facts();
            if (f) send({ item: picked, facts: f });
          },
        },
        el(
          'header',
          {},
          el('h2', { id: 'thing-title' }, `${type.name}: which item is it?`),
          iconButton('close', 'Close', () => leave()),
        ),
        el(
          'div',
          { class: 'thing-main' },
          el('div', { class: 'thing-side' }, find, el('div', { class: 'card-look text items-look' }, list, none)),
          form,
        ),
        el('footer', { class: 'items-foot' }, drop, said, go),
      ),
    );
    fill(form, el('p', { class: 'card-empty' }, 'Choose the item this card stands for.'));
    let filled = false; // something was changed in the item's fields
    form.addEventListener('input', () => {
      filled = true;
    });
    const leave = guardDialog({ el, iconButton }, dialog, () =>
      filled && !go.disabled
        ? {
            title: 'Save what you filled in?',
            text: 'It isn’t saved yet. If you close now, it’s gone.',
            go: () => {
              form.closest('form').requestSubmit();
              return false;
            },
          }
        : null,
    ); // the form says how it went
    dialog.addEventListener('keydown', (e) => e.stopPropagation()); // the board has keys of its own
    dialog.addEventListener('close', () => {
      turn++;
      fadeAway(dialog);
      if (restore?.isConnected) restore.focus({ preventScroll: true });
    });
    document.body.append(dialog);
    showWindow(dialog);
    call('/items').then((r) => {
      if (!dialog.open) return;
      if (!r.ok || !r.at) {
        none.textContent = r.error || 'Invento isn’t answering. Try again in a moment.';
        return;
      }
      items = r.items;
      rows();
      if (was && items.some((x) => x.id === was)) {
        choose(was);
        rows();
      }
      startIn(find, dialog);
    });
  }
  return { of: (id) => now.get(id), look, keep, open };
}
