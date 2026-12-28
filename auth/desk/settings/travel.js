// Settings, Computers: travel mode, in which Browser cards open on a computer of theirs without a yes there. The passkey and the signing are in travel-key.js.
import { passkeyHere } from './check.js';
import { callTravel, getReady, turnOn } from './travel-key.js';

const MOST = 30,
  USUAL = 7;
const iso = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const inDays = (n) => {
  const d = new Date();
  return iso(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
};
const words = (day) =>
  new Date(`${day}T12:00:00`).toLocaleDateString([], { weekday: 'short', month: 'long', day: 'numeric' });
const names = (all) => new Intl.ListFormat('en', { type: 'conjunction' }).format(all.map((c) => c.name));

/** The part of that page: { view, load(), stop() }. */
export function travelPart({ el, fill, info, words: press, line, hear }) {
  const about = el('small', {}),
    { node: under, say } = line(about),
    actions = el('div', { class: 'set-actions' }),
    more = el('div', { class: 'travel-more' });
  const view = el(
    'div',
    { class: 'travel' },
    el(
      'div',
      { class: 'set-row' },
      el(
        'span',
        { class: 'set-what' },
        el(
          'span',
          { class: 'set-name' },
          'Travel mode',
          info(
            'travel-tip',
            'About travel mode',
            'Until a day you choose, Browser cards open on your computer without anyone there pressing Allow. Each device you use asks for your passkey once a day. What an AI asks for still needs a yes at the computer. The computer has to be awake. While it’s on, someone who has broken into Hetu could use your next Face ID to open a browser there.',
          ),
        ),
        under,
      ),
      actions,
    ),
    more,
  );
  let state = null,
    choosing = false,
    drawn = '',
    timer = 0,
    busy = false;

  /** A button that waits for its work, and says how that went. */
  function button(name, go, attrs = {}) {
    return press(
      name,
      async (e) => {
        const b = e.currentTarget;
        busy = true;
        b.disabled = true;
        b.setAttribute('aria-busy', 'true');
        const r = await go();
        b.disabled = false;
        b.removeAttribute('aria-busy');
        busy = false;
        if (r?.ok) choosing = false;
        await load(true);
        if (r && !r.ok) say(r.error || 'That didn’t work. Try again.', { bad: true, stay: true });
        else if (r?.not?.length) say(`Not on ${names(r.not)}: ${r.not[0].error}`, { bad: true, stay: true });
      },
      attrs,
    );
  }
  function dayForm(ready, now) {
    const day = el('input', {
      type: 'date',
      'aria-label': 'Last day',
      min: inDays(0),
      max: inDays(MOST),
      value: now || inDays(USUAL),
    });
    return el(
      'div',
      { class: 'set-row card-fade' },
      el('span', { class: 'set-what' }, 'Last day'),
      el(
        'div',
        { class: 'set-actions' },
        day,
        button(now ? 'Change' : 'Turn on', async () => {
          if (!day.value || day.value < day.min || day.value > day.max)
            return { ok: false, error: `Choose a day from today to ${words(day.max)}.` };
          return turnOn(
            ready.map((c) => c.id),
            day.value,
            state,
          );
        }),
      ),
    );
  }
  function draw() {
    const all = state.computers,
      waits = all.find((c) => c.waits && c.on),
      ready = all.filter((c) => c.ready && c.on),
      away = all.filter((c) => c.ready && !c.on && !c.until && !c.leaving),
      on = all.filter((c) => c.until),
      leaving = all.filter((c) => c.leaving),
      extra = [];
    fill(actions);
    if (on.length) {
      about.textContent = `On until ${words(on[0].until)}, on ${names(on)}.`;
      fill(
        actions,
        ready.length && !choosing
          ? press('Change day', () => {
              choosing = true;
              draw();
              more.querySelector('input')?.focus();
            })
          : null,
        button('Turn off', () => callTravel('', 'DELETE')),
      );
      if (choosing && ready.length) extra.push(dayForm(ready, on[0].until));
    } else if (ready.length) {
      about.textContent = `Off. ${names(ready)} ${ready.length > 1 ? 'are' : 'is'} ready, for ${MOST} days at most.`;
      extra.push(dayForm(ready, ''));
    } else if (leaving.length) about.textContent = 'Off.';
    else if (away.length) about.textContent = `Off. ${names(away)} isn’t connected, so it can’t be turned on now.`;
    else if (!waits)
      about.textContent = all.length
        ? 'To begin, open the Hetu app on your Mac. In its Settings, under Programs, press “Get ready to travel…”.'
        : 'It needs the newest Hetu app on your Mac.';
    else about.textContent = '';
    about.hidden = !about.textContent;
    if (waits)
      extra.unshift(
        el(
          'div',
          { class: 'set-row card-fade' },
          el(
            'span',
            { class: 'set-what' },
            `${waits.name} waits for your passkey`,
            el('small', {}, 'It may turn travel mode on from anywhere then.'),
          ),
          el(
            'div',
            { class: 'set-actions' },
            button(passkeyHere(), async () => {
              const r = await getReady(waits.id, state);
              if (r.ok) hear(`${waits.name} is ready.`);
              return r;
            }),
          ),
        ),
      );
    if (leaving.length)
      extra.push(
        el(
          'small',
          { class: 'card-fade', role: 'status' },
          `${names(leaving)} hasn’t heard yet that it’s off. It will as soon as it’s connected.`,
        ),
      );
    fill(more, extra);
  }
  async function load(must = false) {
    const r = await callTravel();
    if (busy && !must) return;
    if (!r.ok) {
      if (!state) view.hidden = true; // a Hetu without it
      return;
    }
    view.hidden = false;
    // Drawn again only when it's another, or a day someone is choosing would go back.
    const is = JSON.stringify(r.computers);
    state = r;
    if (is === drawn && !must) return;
    drawn = is;
    draw();
  }
  const stop = () => clearInterval(timer);
  return {
    view,
    load() {
      stop();
      timer = setInterval(() => {
        if (!view.isConnected) stop();
        else if (!document.hidden && !busy) load();
      }, 4000);
      load();
    },
    stop,
  };
}
