// Settings: how much of the room a person has on Hetu's server they use, and for what (src/people/allowance.js counts it),
// which of their own computers keep copies of the large files (src/cards/homes.js), and which take files for AIs (takers.js).
import { api } from '../shared/api.js';
import { bytes, outOf } from './performance.js';
import { KINDS } from './takes-room.js';
import { ago } from './computers.js';
import { takersPart } from './takers.js';

const NEAR = 0.9;
/** What to say under the list. of: how much is used, 0 to 1 and over. */
export function inShort(of, most) {
  if (of >= 1)
    return `Your ${bytes(most)} are used up. What you write still saves. New pictures, clips and files wait until there’s room.`;
  return of >= NEAR
    ? `There’s ${bytes(most * (1 - of))} left. What you write always saves. New pictures, clips and files need room.`
    : 'What you write always saves, also when it’s full. Hetu never deletes anything to make room.';
}
const many = (n, one) => `${n.toLocaleString()} ${n === 1 ? one : `${one}s`}`;

/** What to say of a computer that keeps copies, or could. files: { n, bytes } of all there are to keep. */
export function aboutHome(c, files) {
  if (!c.allowed) return 'Gets no copies yet';
  if (!c.offers) return 'Switched off in the Hetu app there';
  const has =
    c.n < files.n ? `${c.n} of ${many(files.n, 'file')}, ${bytes(c.bytes)}` : `${many(c.n, 'file')}, ${bytes(c.bytes)}`;
  return [has, c.on ? '' : 'not connected', c.n && c.checkedAt ? `checked ${ago(c.checkedAt)}` : '']
    .filter(Boolean)
    .join(' · ');
}

/** The page: { view, load(), stop() }. */
export function storagePart({ el, fill, info, knob }) {
  const view = el('div', { class: 'set-page perf' }, el('p', { class: 'quiet' }, 'Loading…'));
  const part = (of) =>
    el(
      'span',
      { class: 'perf-part', 'aria-hidden': 'true' },
      el('i', { style: { width: `${100 * Math.max(0, Math.min(1, of || 0))}%` } }),
    );
  // The computers. What's said of each changes in place, so a switch keeps the focus while files are on their way.
  const homes = el('div', { class: 'store-homes' }),
    takers = takersPart({ el, fill, info, knob }),
    says = new Map();
  let shown = '',
    timer = 0;
  function show(home) {
    homes.hidden = !home;
    if (!home) return;
    const now = JSON.stringify(home.computers.map((c) => [c.id, c.name, c.allowed, c.offers]));
    if (now !== shown) {
      shown = now;
      says.clear();
      fill(
        homes,
        el(
          'p',
          { class: 'set-name' },
          'Copies on your computers',
          info(
            'set-homes-tip',
            'About copies on your computers',
            'Files of 1 MB and more in your notes, copied to computers of your own. Hetu’s server keeps its copy too. They’re plain files there, so whoever can use that computer can open them. A file you delete in Hetu stays on the computer until you delete it there.',
          ),
        ),
        home.computers.length
          ? home.computers.map((c) => {
              const facts = el('small', { class: 'quiet' }),
                bad = el('small', { class: 'bad', hidden: true }),
                id = `home-${c.id}`;
              says.set(c.id, { facts, bad });
              return el(
                'div',
                { class: 'set-row' },
                el('span', { class: 'set-what' }, el('label', { class: 'set-name', for: id }, c.name), facts, bad),
                knob({
                  id,
                  on: c.allowed,
                  set: (on) => put(c.id, on),
                  failed: (text) => {
                    bad.textContent = text;
                    bad.hidden = !text;
                  },
                }),
              );
            })
          : el(
              'p',
              { class: 'quiet' },
              'None yet. In the menu of the Hetu app on a computer, switch on “Keep Copies of Large Files Here”. On Windows or Linux, use its command “files on”. Then it shows up here.',
            ),
      );
    }
    for (const c of home.computers) {
      const { facts, bad } = says.get(c.id);
      facts.textContent = aboutHome(c, home.files);
      bad.textContent = c.allowed ? c.problem : '';
      bad.hidden = !bad.textContent;
    }
    clearTimeout(timer);
    if (home.computers.some((c) => c.allowed && c.on && c.offers && c.n < home.files.n))
      timer = setTimeout(async () => {
        const d = await read();
        if (timer && d) show(d.home);
      }, 5000);
  }
  async function put(id, on) {
    try {
      const r = await api(`/desk/api/storage/home/${id}`, { method: on ? 'PUT' : 'DELETE' });
      if (!r.ok) return false;
      const { home } = await r.json();
      shown = JSON.stringify(home.computers.map((c) => [c.id, c.name, c.allowed, c.offers]));
      show(home);
      return true; // the switch shows it already
    } catch {
      return false;
    }
  }
  const stop = () => {
    clearTimeout(timer);
    timer = 0;
  };
  const read = async () => {
    try {
      const r = await api('/desk/api/storage');
      return r.ok ? await r.json() : null;
    } catch {
      return null;
    }
  };
  async function load() {
    const d = await read();
    if (!d) {
      if (!view.querySelector('.perf-top'))
        fill(view, el('p', { class: 'bad' }, 'This can’t be read just now. Try again in a moment.'));
      return;
    }
    const of = d.used / d.most,
      most = Math.max(...d.kinds.map((k) => k.bytes), 1),
      words = outOf(d.used, d.most),
      cut = words.indexOf(' of ');
    fill(
      view,
      el(
        'div',
        { class: 'perf-sum' },
        el(
          'p',
          { class: 'perf-top' },
          el('b', {}, words.slice(0, cut)),
          el('small', {}, `${words.slice(cut + 1)} on Hetu’s server`),
          info(
            'set-storage-tip',
            'About storage',
            'Everything you keep on Hetu’s server counts together: boards, cards, notes, old versions, pictures, clips and files. Only you see this list.',
          ),
        ),
        el(
          'div',
          { class: `perf-disk store-disk${of >= NEAR ? ' near' : ''}`, role: 'img', 'aria-label': words },
          el('i', { style: { width: `${100 * Math.min(1, of)}%` } }),
        ),
      ),
      d.kinds.length
        ? el(
            'ul',
            { class: 'perf-rows' },
            d.kinds.map((k) =>
              el(
                'li',
                {},
                el('span', {}, KINDS[k.id]?.[0] ?? k.id),
                el('small', {}, KINDS[k.id]?.[1] ? many(k.n, KINDS[k.id][1]) : ''),
                part(k.bytes / most),
                el('span', { class: 'perf-size' }, bytes(k.bytes)),
              ),
            ),
          )
        : null,
      el(
        'small',
        { class: 'perf-foot' },
        d.missing ? 'The notes couldn’t be asked just now, so their size may be old or missing here. ' : null,
        inShort(of, d.most),
      ),
      homes,
      takers.view,
    );
    show(d.home);
    takers.show(d.takers);
  }
  return { view, load, stop };
}
