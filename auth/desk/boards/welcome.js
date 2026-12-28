// The Guide card: a few short pages on how a board works, for someone who has just come (src/boards/welcome.js puts it on their first
// board). Each page has a drawing over its words. The drawing keeps its place and its size, so only the words change.
const NS = 'http://www.w3.org/2000/svg',
  AT = 'hetu-desk:guide';
const svg = (tag, attrs = {}, ...kids) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  n.append(...kids);
  return n;
};
/** A little card: its bar, and what's in it. */
const box = (x, y, w, h, { inside = [] } = {}) =>
  svg(
    'g',
    {},
    svg('rect', { class: 'g-box', x, y, width: w, height: h, rx: 5 }),
    svg('path', { class: 'g-top', d: `M${x} ${y + 5}a5 5 0 0 1 5-5h${w - 10}a5 5 0 0 1 5 5v7h-${w}z` }),
    svg('circle', { class: 'g-mark', cx: x + 8, cy: y + 6, r: 2.2 }),
    ...inside,
  );
const cord = (d) => svg('path', { class: 'g-cord', d });
const port = (x, y) => svg('circle', { class: 'g-port', cx: x, cy: y, r: 3.5 });
const line = (d) => svg('path', { class: 'g-line', d });
const hand = (x, y) => svg('path', { class: 'g-hand', d: `M${x} ${y}l13 5.5-5.6 2-2.2 5.7z` });
const DRAWINGS = {
  board: () => [
    box(28, 20, 66, 46),
    box(146, 14, 66, 38),
    box(128, 72, 66, 40),
    cord('M61 66v18a8 8 0 0 0 8 8h59'),
    cord('M179 52v20'),
    port(61, 66),
    port(179, 52),
    port(179, 72),
  ],
  video: () => [
    box(12, 34, 60, 50, {
      inside: [
        svg('circle', { class: 'g-fill', cx: 42, cy: 60, r: 7 }),
        svg('path', { class: 'g-fill', d: 'M29 82a13 11 0 0 1 26 0z' }),
      ],
    }),
    box(90, 34, 60, 50, {
      inside: [svg('path', { class: 'g-fill', d: 'M120 49l5 11 11 5-11 5-5 11-5-11-11-5 11-5z' })],
    }),
    box(168, 34, 60, 50, { inside: [line('M184 65l9 9 17-17')] }),
    cord('M72 60h18'),
    cord('M150 60h18'),
    port(72, 60),
    port(90, 60),
    port(150, 60),
    port(168, 60),
  ],
  cords: () => [
    box(34, 12, 72, 36),
    box(134, 78, 72, 36),
    cord('M70 48v7a8 8 0 0 0 8 8h84a8 8 0 0 1 8 8v7'),
    port(70, 48),
    port(170, 78),
    hand(174, 84),
  ],
  cards: () => [
    svg('circle', { class: 'g-ring', cx: 120, cy: 63, r: 50 }),
    ...Array.from({ length: 6 }, (_, i) => {
      const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
      return svg('circle', {
        class: i === 1 ? 'g-fill' : 'g-dot',
        cx: (120 + Math.cos(a) * 34).toFixed(1),
        cy: (63 + Math.sin(a) * 34).toFixed(1),
        r: 9,
      });
    }),
    hand(120, 60),
  ],
  apps: () => [
    box(20, 24, 92, 78, { inside: [line('M32 52h68M32 66h68M32 80h42')] }),
    box(128, 24, 92, 78, {
      inside: [38, 60].flatMap((y) =>
        [0, 1, 2].map((i) => svg('rect', { class: 'g-fill', x: 138 + i * 25, y: y + 6, width: 20, height: 16, rx: 2 })),
      ),
    }),
  ],
  chain: () => [
    box(12, 34, 60, 50, { inside: [line('M22 56h40M22 65h40M22 74h26')] }),
    ...[90, 168].map((x) =>
      box(x, 34, 60, 50, {
        inside: [svg('path', { class: 'g-fill', d: `M${x + 30} 51l4 10 10 4-10 4-4 10-4-10-10-4 10-4z` })],
      }),
    ),
    cord('M72 60h18'),
    cord('M150 60h18'),
    port(72, 60),
    port(90, 60),
    port(150, 60),
    port(168, 60),
  ],
  mac: () => [
    svg('rect', { class: 'g-box', x: 22, y: 26, width: 96, height: 62, rx: 5 }),
    svg('path', { class: 'g-box', d: 'M10 88h120l-6 9a4 4 0 0 1-3 1.5H19a4 4 0 0 1-3-1.5z' }),
    svg('path', { class: 'g-fill', d: 'M70 39l5 13 13 5-13 5-5 13-5-13-13-5 13-5z' }),
    box(158, 32, 66, 50, { inside: [line('M168 54h46M168 63h46M168 72h28')] }),
    cord('M118 57h40'),
    port(118, 57),
    port(158, 57),
  ],
  agent: () => [
    box(24, 26, 78, 56, { inside: [line('M36 50h54M36 60h54M36 70h32')] }),
    box(138, 44, 78, 56, { inside: [line('M150 68h54M150 78h54M150 88h32')] }),
    cord('M102 62h36'),
    port(102, 62),
    port(138, 62),
    svg('circle', { class: 'g-ai', cx: 216, cy: 44, r: 13 }),
    svg('path', { class: 'g-ai-mark', d: 'M216 36l2.4 5.6 5.6 2.4-5.6 2.4-2.4 5.6-2.4-5.6-5.6-2.4 5.6-2.4z' }),
  ],
  yours: () => [
    svg('rect', { class: 'g-tab', x: 14, y: 14, width: 212, height: 98, rx: 5 }),
    svg('path', { class: 'g-tab g-on', d: 'M74 14h147a5 5 0 0 1 5 5v88a5 5 0 0 1-5 5H74z' }),
    svg('rect', { class: 'g-tab g-on', x: 21, y: 38, width: 46, height: 15, rx: 4 }),
    line('M29 27h26'),
    line('M29 45.5h26'),
    line('M29 64h20'),
    line('M150 53v20M140 63h20'),
  ],
};

/** The pages. phone: on a phone, where the cards stand in one column and no cords are drawn. ai: whether this person can have Semantic cards. computers: whether they can use computers of their own, through the Hetu client. agents: whether an AI they connect can work on their boards. */
export const pagesFor = (phone, ai = true, computers = false, agents = false) =>
  [
    {
      title: 'This is a board',
      art: 'board',
      text: phone
        ? [
            'Cards do one thing each, and cords carry what they make from one to the next.',
            'On a phone they stand under each other, in the order things flow. On a computer you can lay them out and move the cords yourself.',
          ]
        : [
            'Cards do one thing each, and cords carry what they make from one to the next.',
            'Move a card by its title bar and resize it from its corner. Drag the background to look around, and pinch or turn a mouse’s wheel to zoom.',
          ],
    },
    {
      title: 'Play with these',
      art: 'video',
      text: [
        'Press the camera on the Webcam and move the Slider. The picture goes through the Kaleidoscope to Capture, where the snowflake freezes it.',
        'What the camera sees stays on this device.',
      ],
    },
    {
      title: 'Change the cords',
      art: 'cords',
      text: phone
        ? [
            'Open the Wave’s menu with the three dots, press **Send its level to**, and choose the Kaleidoscope.',
            'The Wave takes the Slider’s place, and the picture moves by itself.',
          ]
        : [
            'Drag from the socket under the Wave to the one on the Kaleidoscope where the Slider’s cord ends. The Wave takes its place, and the picture moves by itself.',
            'To unplug a cord, press it, then Delete.',
          ],
    },
    {
      title: 'Add more cards',
      art: 'cards',
      text: phone
        ? ['The **+** button lists every card there is.', 'The book in a card’s menu says how that card is used.']
        : [
            'Press **A** for a quick menu, or **Enter** and type a card’s name. The **+** button lists them all.',
            'The book on a card’s title bar says how that card is used.',
          ],
    },
    ai
      ? {
          title: 'Let an AI do a step',
          art: 'chain',
          key: true,
          text: [
            'Press Run on the Semantic card under **In my kitchen**. It suggests a dinner, and the next card turns that into an invitation.',
          ],
          before: computers
            ? 'They need a key from Anthropic, who charge for what you use, or your Mac: see the next page.'
            : 'They need your own key from Anthropic, who charge you for what you use.',
          after: 'Your key is in. Change the list or a prompt, and run it again.',
        }
      : null,
    computers
      ? {
          title: 'Let your Mac help',
          art: 'mac',
          computers: true,
          text: [
            'With the **Hetu Client** app, a model on your Mac or your Claude plan can answer a Semantic card. Choose it on the card, where it says Claude.',
            'Draw Things can make pictures through it, and a board kept on the Mac opens without internet.',
            phone ? 'To get it, open **Settings** from the Hetu menu on your Mac, then **Computers**.' : '',
          ].filter(Boolean),
        }
      : null,
    agents
      ? {
          title: 'Work with your own AI',
          art: 'agent',
          agents: true,
          text: [
            'Connect **Claude**, and it can make cards and boards with you. Its violet circle at the top right says what it’s doing. Press the circle to pause it.',
            'In Safari and on phones, a card it changed waits for a press. **Trust** opens them for a while.',
          ],
        }
      : null,
    { title: 'Bring in your apps', art: 'apps', apps: true, text: ['The apps shared with you open as cards too.'] },
    {
      title: 'Make it yours',
      art: 'yours',
      desk: true,
      text: [
        'Change anything here you like. When you’re done with this board, delete it from its settings (the gear at the top left).',
        '**Show the guide** in the Hetu menu (the dots) brings it back.',
      ],
    },
  ].filter(Boolean);
/** Words with **bold** in them. */
const said = (el, text) =>
  el(
    'p',
    {},
    text.split('**').map((t, i) => (i % 2 ? el('b', {}, t) : t)),
  );

const kept = () => {
  try {
    return Number(localStorage.getItem(AT)) || 0;
  } catch {
    return 0;
  }
};
/** h: the desk's helpers. apps: [{ label, icon, add() }], what this person has. next: { name, open() }, a board of their own, or null.
 *  ai: { ready() → whether their Claude key is there, or null when that isn't known yet, add(), told(fn): call fn when it may have changed }, or null.
 *  computers: opens Settings where a computer is added, or null for someone who can't have one here.
 *  agents: opens how to connect an AI, or null for someone whose boards an AI can't work on. */
export function guideView(
  { el, fill, icon, iconButton },
  { phone = false, apps = [], next = null, ai = null, computers = null, agents = null } = {},
) {
  const pages = pagesFor(phone, !!ai, !!computers, !!agents);
  let at = Math.min(kept(), pages.length - 1);
  const art = el('div', { class: 'guide-art', 'aria-hidden': 'true' }),
    words = el('div', { class: 'card-look text guide-words', tabindex: '0', role: 'group', 'aria-live': 'polite' });
  const go = (n) => {
    at = Math.max(0, Math.min(pages.length - 1, n));
    try {
      localStorage.setItem(AT, String(at));
    } catch {}
    draw();
  };
  const onward = iconButton('next', 'Next page', () => go(at + 1), { class: 'icon card-go' }),
    back = iconButton('back', 'Page before', () => go(at - 1)),
    where = el('span', { class: 'card-said' });
  const row = (i, label, onclick) =>
    el('li', {}, el('button', { type: 'button', onclick }, icon(i), el('span', {}, label)));
  function draw() {
    const p = pages[at],
      ready = p.key ? ai.ready() : null;
    fill(art, svg('svg', { viewBox: '0 0 240 126' }, ...DRAWINGS[p.art]()));
    const rows = p.apps
      ? apps.map((a) => row(a.icon, `Put ${a.label} on this board`, a.add))
      : p.desk && next
        ? [row('board', `Go to ${next.name}`, next.open)]
        : p.key && ready === false
          ? [row('key', 'Add your key', ai.add)]
          : p.computers && !phone
            ? [row('laptop', 'Get it in Settings', computers)]
            : p.agents
              ? [row('cord', 'Connect your AI', agents)]
              : [];
    fill(
      words,
      el('h2', {}, p.title),
      (p.apps && !apps.length
        ? ['When someone shares an app with you, it opens as a card too. You’ll find it under the **+** button.']
        : [...p.text, ready === null ? '' : ready ? p.after : p.before].filter(Boolean)
      ).map((t) => said(el, t)),
      rows.length ? el('ul', { class: 'card-pick' }, rows) : null,
    );
    words.scrollTop = 0;
    where.textContent = `${at + 1} of ${pages.length}`;
    onward.disabled = at === pages.length - 1;
    back.disabled = at === 0;
  }
  ai?.told(() => {
    if (pages[at].key) draw();
  });
  draw();
  return el(
    'div',
    { class: 'card-root guide-card' },
    art,
    words,
    el('div', { class: 'card-bar' }, onward, back, where),
  );
}
