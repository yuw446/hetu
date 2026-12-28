// The Board page of Settings (settings.js), with its switches in groups beside each other, and the page of the double-click menu.
import { heldLine } from './mode-pick.js';
import { icon } from '../shared/icons.js';
import { slots, withMore, FAR } from '../boards/ring.js';
import { WHEELS } from '../boards/wheel.js';
import { ASKS } from '../notes/links-out.js';

const soundRows = ({ el, settingRow }, sounds) => {
  const slider = el('input', {
    type: 'range',
    id: 'set-volume',
    min: 0,
    max: 100,
    step: 5,
    disabled: !sounds.on,
    oninput: () => sounds.setVolume(Number(slider.value)),
    onchange: () => sounds.sample(),
  });
  slider.value = String(sounds.volume);
  return [
    settingRow({
      id: 'set-sounds',
      name: 'Sounds',
      about:
        'Short sounds when you move cards, plug in cords and run them, and when something waits for you. They stay quiet while a card listens, plays or records. This is kept on this device.',
      on: sounds.on,
      set: (on) => {
        sounds.turn(on);
        slider.disabled = !on;
        return true;
      },
    }),
    el(
      'div',
      { class: 'set-row' },
      el('span', { class: 'set-what' }, el('label', { class: 'set-name', for: 'set-volume' }, 'Volume')),
      slider,
    ),
  ];
};

/** The way back to Hetu's own look, whatever is in use. This window keeps Hetu's own anyway (KEEPS in looks.js). */
function lookPart({ el }, look) {
  const said = el(
    'span',
    { class: 'set-about', role: 'status' },
    'All of Hetu has the look you put to use from a card.',
  );
  const back = el(
    'button',
    {
      type: 'button',
      class: 'plain',
      onclick: async () => {
        back.disabled = true;
        const no = await look();
        said.textContent = no || 'Hetu’s own look is back.';
        back.disabled = !no;
      },
    },
    'Back to Hetu’s own',
  );
  return el(
    'div',
    { class: 'set-row', 'data-own-look': '' },
    el('span', { class: 'set-what' }, el('span', { class: 'set-name' }, 'Look'), said),
    back,
  );
}

/** The charts people wrote that are in use, each with its way back. */
function chartsPart({ el, fill }, charts) {
  const box = el('div', { class: 'set-charts', 'data-own-look': '' });
  function draw(no = '') {
    const all = charts.list(),
      gone = async (as) => {
        for (const b of box.querySelectorAll('button')) b.disabled = true;
        draw(await charts.stop(as));
      },
      back = (words, as) => el('button', { type: 'button', class: 'plain', onclick: () => gone(as) }, words);
    fill(
      box,
      all.map((d) =>
        el(
          'div',
          { class: 'set-row' },
          el(
            'span',
            { class: 'set-what' },
            el('span', { class: 'set-name' }, d.as === 'chart' ? 'Every chart' : `Charts called “${d.as}”`),
            el(
              'span',
              { class: 'set-about' },
              `Drawn by ${d.title}${d.given ? ', whose code came from someone else' : ''}.`,
            ),
          ),
          back(d.as === 'chart' ? 'Back to Hetu’s own' : 'Stop using it', d.as),
        ),
      ),
      all.length > 1
        ? el(
            'div',
            { class: 'set-row' },
            el('span', { class: 'set-what' }, el('span', { class: 'set-name' }, 'All of them')),
            back('Back to Hetu’s own for all', undefined),
          )
        : null,
      el('p', { class: 'set-about', role: 'status' }, no || (all.length ? '' : 'Hetu’s own charts are back.')),
    );
  }
  draw();
  return box;
}

/** The page: every switch in view at once, in groups by what they are about. has: what openSettings was given. */
export function boardPage(kit, has) {
  const { el, info, settingRow, choiceRow } = kit;
  const {
    marks = true,
    setMarks,
    strong = false,
    setStrong,
    edge = true,
    setEdge = null,
    see = true,
    setSee = null,
    newer = null,
    stable = true,
    setStable,
    calm = false,
    setCalm,
    load = false,
    setLoad = null,
    apart = null,
    scheme = '',
    setScheme,
    look = null,
    charts = null,
    change = null,
    side = true,
    setSide,
    peek = null,
    wheel = null,
    links = null,
    sounds = null,
    safe = null,
  } = has;
  function wheelPart() {
    const pick = el(
      'select',
      { id: 'set-wheel', onchange: () => wheel.set(pick.value) },
      Object.entries(WHEELS).map(([k, t]) => el('option', { value: k }, t)),
    );
    pick.value = wheel.mode;
    return el(
      'div',
      { class: 'set-row' },
      el(
        'span',
        { class: 'set-what' },
        el(
          'span',
          { class: 'set-name' },
          el('label', { for: 'set-wheel' }, 'Scroll wheel'),
          info(
            'set-wheel-tip',
            'About the scroll wheel',
            'A mouse’s wheel zooms where you point. On a Mac’s trackpad, two fingers move the board and a pinch zooms. If your mouse moves the board instead, Hetu takes it for a trackpad: choose “Zooms”. You can always drag the board, or hold the middle button. Click that twice to go back to 100%. This is kept on this device.',
          ),
        ),
      ),
      pick,
    );
  }

  const group = (name, ...rows) => {
    const all = rows.flat().filter(Boolean);
    return all.length ? el('section', { class: 'set-group', 'aria-label': name }, el('h3', {}, name), all) : null;
  };
  return el(
    'div',
    { class: 'set-page' },
    change ? heldLine({ el }) : null,
    look ? lookPart(kit, look) : null,
    charts?.list().length ? chartsPart(kit, charts) : null,
    el(
      'div',
      { class: 'set-cols' },
      el(
        'div',
        {},
        group(
          'Look',
          choiceRow({
            id: 'set-scheme',
            name: 'Theme',
            about:
              'Light or dark, for all of Hetu and the cards on your boards. System follows what each device is set to.',
            all: { '': 'System', light: 'Light', dark: 'Dark' },
            now: scheme,
            set: setScheme,
          }),
          choiceRow({
            id: 'set-motion',
            name: 'Animations',
            about:
              'Dynamic: cards and windows grow as they open and shrink as they close. Less Motion: they fade in and out. A device that’s set to reduce motion shows neither.',
            all: { dynamic: 'Dynamic', less: 'Less Motion' },
            now: calm ? 'less' : 'dynamic',
            set: (v) => setCalm(v === 'less'),
          }),
          settingRow({
            id: 'set-marks',
            name: 'Icons in sockets',
            about:
              'When off, a socket shows its icon when you point at it or drag a cord. Hold Shift, or tap a socket, to see them all.',
            on: marks,
            set: setMarks,
          }),
          settingRow({
            id: 'set-strong',
            name: 'Stronger borders',
            about:
              'The borders you give cards are dimmed, so they stay behind what’s on the cards. When on, they show at full strength.',
            on: strong,
            set: setStrong,
          }),
        ),
        group(
          'AIs',
          setEdge
            ? settingRow({
                id: 'set-edge',
                name: 'Line when an AI is here',
                about:
                  'When an AI is on the board you’re looking at, a violet line goes round it with the AI’s name. It’s brighter while the AI changes things, and goes five minutes after the last thing it did there.',
                on: edge,
                set: setEdge,
              })
            : null,
          setSee
            ? settingRow({
                id: 'set-see',
                name: 'Let AIs see your view',
                about:
                  'An AI you connected can ask which board you’re on, where you’ve moved and zoomed to, and which cards are in view, so you needn’t describe it. It can also ask for a picture of a card on that board, as the card looks just then: never a private one, nor one that a webcam or a shared screen leads to. Your open desk shows when one asks. Hetu also notes your view, unasked, when you turn to another window or put Hetu away. It keeps only the last view, for an hour.',
                on: see,
                set: setSee,
              })
            : null,
        ),
        group(
          'Performance',
          setLoad
            ? settingRow({
                id: 'set-load',
                name: 'Performance on the board',
                about:
                  'Shows how smoothly the open board draws, how much its cards’ code takes and the memory your browser tells about, in a small window you can drag anywhere. Press it to see each card. With this off, a board that takes a lot still says so, once.',
                on: load,
                set: setLoad,
              })
            : null,
          apart ? settingRow(apart) : null,
        ),
      ),
      el(
        'div',
        {},
        group(
          'Layout',
          setSide
            ? settingRow({
                id: 'set-side',
                name: 'Boards down the side',
                about: 'When off, the boards are tabs along the top. A phone always has them in a list.',
                on: side,
                set: setSide,
              })
            : null,
          peek ? settingRow(peek) : null,
          settingRow({
            id: 'set-stable',
            name: 'Stable layout',
            about:
              'When on, things keep their places, even if that leaves gaps. When off, they move closer together: cards make room when you resize, add or close one next to them, a webcam folds to its bar while a filter shows its picture, and in play mode the sockets in use close up to the left and menus show only what you can use.',
            on: stable,
            set: setStable,
          }),
          wheel ? wheelPart() : null,
        ),
        group(
          'Cards',
          newer?.(settingRow),
          safe
            ? settingRow({
                id: 'set-safe',
                name: 'Safe mode in this browser',
                about: `Custom cards, web pages, PDFs, 3D models and apps open only when you press, and say first what they would do. Good for a work computer. The page loads again. On a new computer, open ${safe.address} and nothing runs before it’s on.`,
                on: safe.on,
                set: safe.set,
              })
            : null,
        ),
        group(
          'Notes',
          links
            ? choiceRow({
                id: 'set-links',
                name: 'Confirm links',
                about:
                  'Hetu says where a link in a note goes before it opens in a new tab. “External” leaves out your own apps, which are under the same domain as Hetu. A link to a card or a thing that opens here never asks.',
                all: ASKS,
                now: links.now(),
                set: links.set,
              })
            : null,
        ),
        sounds ? group('Sound', soundRows(kit, sounds)) : null,
      ),
    ),
  );
}

/** The ring as it is on the board, and beside it every card there is, to press in or out: the ones it had when this opened come first, and none moves. Each press saves. */
export function quickPage({ el, fill, iconButton, badge, info, line, knob }, quick) {
  const same = (a, b) => a.length === b.length && a.every((k, i) => k === b[i]),
    find = (key) => quick.all.find((k) => k.key === key);
  let now = [...quick.now],
    saved = now,
    last = Promise.resolve();
  const count = el('small'),
    { node: under, say, back } = line(count),
    ring = el('div', { class: 'quick-ring', 'aria-hidden': 'true' });
  const all = el(
    'div',
    { class: 'quick-cards', role: 'group', 'aria-label': 'Cards in the double-click menu' },
    [...now.map(find).filter(Boolean), ...quick.all.filter((k) => !now.includes(k.key))].map((k) =>
      el(
        'button',
        {
          type: 'button',
          class: 'quick-card',
          'data-key': k.key,
          title: k.about || null,
          style: { '--accent': k.accent },
          onclick: () => press(k),
        },
        badge(k.icon),
        el('span', {}, k.name),
        el('small'),
      ),
    ),
  );
  const undo = iconButton('undo', 'Back to the usual cards', () => {
    put([...quick.usual]);
    all.querySelector('button').focus();
  });
  const show = () => {
    for (const b of all.children) {
      const at = now.indexOf(b.dataset.key);
      b.setAttribute('aria-pressed', String(at >= 0));
      b.lastChild.textContent = at >= 0 ? at + 1 : '';
    }
    const on = withMore(now.map(find).filter(Boolean), { icon: 'more', accent: 'var(--dim)' }),
      at = slots(on.length);
    fill(
      ring,
      on.map((k, i) =>
        el(
          'span',
          {
            style: {
              '--accent': k.accent,
              left: `${50 + (at[i].x / FAR) * 38}%`,
              top: `${50 + (at[i].y / FAR) * 38}%`,
            },
          },
          icon(k.icon),
        ),
      ),
    );
    count.textContent = `${now.length} of ${quick.most} cards`;
    undo.style.visibility = same(now, quick.usual) ? 'hidden' : '';
  };
  function put(next) {
    now = next;
    back();
    show();
    // One after another, so the last press is what's kept.
    last = last.then(async () => {
      const ok = await quick.save(same(next, quick.usual) ? null : next);
      if (ok === true) {
        saved = next;
        return;
      }
      if (now === next) {
        now = saved;
        show();
        say(ok, { bad: true });
      }
    });
  }
  function press(k) {
    if (now.includes(k.key))
      return now.length > 1 ? put(now.filter((x) => x !== k.key)) : say('It needs at least one card.');
    if (now.length >= quick.most) return say(`${quick.most} is the most. Take one out first.`);
    put([...now, k.key]);
  }
  show();
  return el(
    'div',
    { class: 'set-page' },
    el(
      'div',
      { class: 'set-row' },
      el(
        'span',
        { class: 'set-what' },
        el(
          'span',
          { class: 'set-name' },
          el('label', { for: 'set-quick' }, 'Double-click menu'),
          info(
            'set-quick-tip',
            'About the double-click menu',
            'Double-click an empty spot on the board, or tap it twice, and move past a card to the edge of the circle to make it there. Clicking a card works too. The cards go round clockwise from the top, in the order you choose them. When off, a double-click on the board does nothing, and pressing A still opens the menu.',
          ),
        ),
        under,
      ),
      el(
        'div',
        { class: 'set-actions' },
        undo,
        knob({
          id: 'set-quick',
          on: quick.on,
          set: quick.turn,
          failed: (text) => (text ? say(text, { bad: true }) : back()),
        }),
      ),
    ),
    el('div', { class: 'quick-pick' }, ring, all),
  );
}
