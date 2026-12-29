import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { lookOf } from '../../src/custom/look.js';
import { ICONS } from '../../desk/shared/icons.js';
import { deskFile, deskScripts, deskText, flat, wholeDesk } from '../source.js';

const DESK = new URL('../../desk/', import.meta.url),
  read = deskText;
const css = `${read('guide/card.css')}${read('guide/ask.css')}`,
  guide = `${read('guide/guide.md')}${read('guide/parts.md')}`,
  examples = fs.readdirSync(new URL('guide/examples/', DESK)).map((f) => read(`guide/examples/${f}`));
const parts = (text) => new Set(text.match(/\bcard-(?!css)[a-z]+\b/g));
const root = (inside, style = '') => `<style>${style}</style><main class="card-root">${inside}</main>`;

test('the guide names every part there is, and none there isn’t', () => {
  const made = new Set([...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\.(card-[a-z]+)/g)].map((m) => m[1]));
  assert.deepEqual([...parts(guide)].sort(), [...made].sort());
  for (const p of parts(examples.join('\n'))) assert.ok(made.has(p), p);
  assert.ok(ICONS.tune);
  for (const [, name] of `${guide}${examples.join('')}`.matchAll(/data-icon="([a-z]+)"/g)) assert.ok(ICONS[name], name);
  for (const [name] of guide.matchAll(/--[a-z](?:[a-z0-9]|-(?=[a-z0-9-]))*/g))
    assert.match(css, new RegExp(`${name}\\b`), name);
});
test('Hetu’s own cards use parts that exist', () => {
  const made = `${css}${read('desk.css')}`;
  for (const f of deskScripts)
    for (const [, all] of read(f).matchAll(/class: '([^']*)'/g))
      for (const c of all.split(' ')) if (/^card-/.test(c)) assert.ok(made.includes(`.${c}`), `${f}: ${c}`);
});
test('the shared styles load nothing, and the desk doesn’t set them again', () => {
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), /@import|url\(/);
  assert.doesNotMatch(css, /<\//);
  // Only the windows have smaller buttons and ticks than a card, set in one place (shared/rows.css).
  const desk = read('desk.css').replace(/:is\(\.connect, \.front-panel, [^{]*\{[^}]*\}/g, (rule) =>
    rule.replace(/--(?:target|tick):/g, ''),
  );
  for (const [, name] of css.slice(0, css.indexOf('.made-page')).matchAll(/(--[\w-]+):/g))
    assert.doesNotMatch(desk, new RegExp(`${name}:`), `${name} is set in desk.css too`);
});
test('pressing a card doesn’t select its words, in Safari too, and text to read or type in stays selectable', () => {
  const css = deskFile('guide/card.css');
  assert.match(css, /:where\(\.made-page, \.card-root\) \{ -webkit-user-select: none; user-select: none; \}/);
  assert.match(
    css,
    /:where\(p, pre, code[^{]*\btextarea\b[^{]*\) \{ -webkit-user-select: text;/,
    'Safari can’t type in a field that says none',
  );
  for (const line of `${css}\n${deskFile('desk.css')}`.split('\n'))
    if (/(?<!-webkit-)user-select:/.test(line)) assert.match(line, /-webkit-user-select:/, line.slice(0, 60));
});
test('holding a name in a bar or a menu doesn’t highlight it, and a board can still be renamed there', () => {
  const desk = deskFile('desk.css');
  for (const c of ['bar', 'trail', 'menu', 'ctx'])
    assert.match(
      desk,
      new RegExp(
        `^:is\\([^)]*\\.${c}\\b[^)]*\\) \\{ -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; \\}`,
        'm',
      ),
      c,
    );
  assert.match(desk, /^:is\(\.bar, \.trail[^)]*\) :is\(input[^)]*\) \{ -webkit-user-select: text;/m);
});
test('a double tap never magnifies the page in Safari, where whatever scrolls has to say so itself, and a magnified page can go back', () => {
  assert.match(
    deskFile('desk.css'),
    /^body, :where\(body:not\(\.phone, \.magnified\) \*\) \{ touch-action: pan-x pan-y; \}/m,
  );
  assert.match(
    read('made-frame.js'),
    /':where\(\*\) \{ touch-action: pan-x pan-y; \}'/,
    'and in a custom card’s frame',
  );
});
test('a card stays in sight while it’s dragged: only a board’s tab in hand is hidden where it was', () => {
  const hides = [
    ...read('desk.css')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .matchAll(/([^{}]+)\{([^{}]*)\}/g),
  ]
    .filter(([, on, does]) => /\.(?:lifted|landing)\b/.test(on) && /display: none|visibility: hidden/.test(does))
    .map(([, on]) => on.trim());
  assert.deepEqual(hides, [':is(.tabs, .tab-spill) .lifted', ':is(.tabs, .tab-spill) .landing']);
});
test('the example cards keep to the guide', () => {
  assert.equal(examples.length, 5);
  for (const x of examples) {
    assert.deepEqual(lookOf(x), []);
    const { inlets, outlets } = JSON.parse(/^<!-- (\{.*\}) -->/.exec(x)[1]),
      top = /<script>\n((?: *\/\/.*\n)+)/.exec(x)?.[1] || '';
    for (const p of [...inlets, ...outlets])
      assert.match(top, new RegExp(`// .*\\b${p.name} {2,}`), 'its ports are listed on top (docs/code.md)');
    assert.match(x, /<div class="card-bar">(?:(?!<\/div>)[\s\S])*<\/div>\s*<\/main>/, 'the bar comes last');
  }
});
test('a card that takes something away without undo or a question is told so', () => {
  const says = (inside, code = '') => lookOf(`${root(inside)}<script>${code}</script>`),
    button = (name, more = '') => `<button class="icon" type="button" ${more} aria-label="${name}"></button>`;
  for (const x of [
    button('Delete all'),
    button('Reset'),
    button('Clear'),
    button('Clear the list'),
    '<button type="button">Start over</button>',
    button('Take it out', 'data-icon="trash"'),
  ]) {
    assert.equal(says(x).length, 1, x);
    assert.match(says(x)[0], /no way back/);
    assert.deepEqual(says(x + button('Bring it back', 'data-icon="undo"')), [], x);
    assert.deepEqual(says(`${x}<section class="card-ask" hidden><p>Delete it?</p></section>`), [], x);
  }
  assert.match(says('', "hetu.icon(b, 'trash', 'Take out')")[0], /trash icon/);
  for (const x of ['Reset the view', 'Clear the search', 'Undelete', 'Add', 'Resettle'])
    assert.deepEqual(says(button(x)), [], x);
  assert.match(says('', "if (confirm('Sure?')) go();").join(), /can’t open/);
  assert.deepEqual(says('', 'function confirm(x) { return x; } confirm(1); order.confirm(2);'), []);
});
test('odd code doesn’t hold up the server while it’s read for advice', () => {
  for (const bit of [
    '<button',
    '<button ',
    '<button>',
    '<button><',
    '<a',
    '<script',
    '<script>',
    '<input ',
    '<table',
    '<!--',
    '<style',
    'confirm(',
    ' ',
    '<',
  ]) {
    const from = performance.now();
    lookOf(bit.repeat(32_000 / bit.length));
    const ms = performance.now() - from;
    assert.ok(ms < 500, `${bit}: ${Math.round(ms)} ms`);
  }
});
test('a card that strays is told where', () => {
  const says = (code, ...why) => {
    const got = lookOf(code);
    assert.equal(got.length, why.length, got.join('\n'));
    why.forEach((w, i) => assert.match(got[i], w));
  };
  says('<p>hi</p>', /card-root/);
  says(root('<button class="icon" data-icon="play"></button>'), /needs a name/);
  says(root('<button class="icon" data-icon="play" aria-label="Run"></button><button>Allow</button>'));
  says(root('<button aria-label="Run">▶️</button>'), /symbol or emoji/);
  says(root('<button data-icon="unicorn" aria-label="Go"></button>'), /no icon called unicorn/);
  says(root('<button class="icon" data-icon="rocket" aria-label="Go"></button>'));
  says(root('<button class="card-go">A</button><button class="card-go">B</button>'), /More than one/);
  says(root('<button data-icon="close" aria-label="Clear the text"></button>'), /X looks as if it closes/);
  says(root('<button data-icon="close" aria-label="Close"></button>'));
  says(root('<div class="card-header">x</div>'), /no part called card-header/);
  says(root('<div class="card-own">x</div>', '.card-own { gap: 1px }'));
  says(root('', 'p { color: var(--primary) }'), /no colour or size called --primary/);
  says(
    root('', '.a { --mine: 1px; gap: var(--mine); color: var(--no, var(--fg)); width: calc(var(--at) * 1px) }') +
      "<script>x.style.setProperty('--at', 2)</script>",
  );
  says(root('<div class="card-bar"></div><div class="card-bar"></div>'), /more than one card-bar/);
  says(
    root('', '.a { box-shadow: 0 0 9px var(--fg) } .b { background: radial-gradient(var(--fg), var(--dim)) }'),
    /gradient or a shadow/,
  );
  says(root('', '.a { box-shadow: none }'));
  says(root('<h1>Word count</h1>'), /heading/);
  says(root('', 'p { font-family: Papyrus }'), /font of its own/);
  says(root('', 'pre { font-family: ui-monospace, monospace; color: var(--dim) } #abc { gap: 1px }'));
  says(
    root('<p style="color:#f00">x</p>', '.a { background: linear-gradient(#123456, #fff) }'),
    /gradient/,
    /colours of its own \(#123456, #f00\)/,
  );
  says(root('', '@media (max-width: 400px) { p { margin: 0 } }'), /@container/);
  says(root('', '@media (prefers-reduced-motion: reduce) { p { margin: 0 } }'));
  // Its own version of a part there is, and the same things only placed, or drawn with the part.
  says(root('<table></table>'), /card-table/);
  says(root('<div class="card-table"><table></table></div>', 'td { width: 30% }'));
  says(root('<ul></ul>', 'ul { margin: 0 } li { padding: 8px 0; border-bottom: 1px solid var(--rule) }'), /card-list/);
  says(root('<ul class="card-list"></ul>', '.card-list li.g { border: 0 }'));
  says(root('', 'nav button.v { border: 0; width: 100% }'), /card-pick/);
  says(root('', '.cols button { flex: 1 } button + p { border: 1px solid }'));
  says(root('', '#name, input.big:focus { background: var(--well) }'), /own fields/);
  says(root('', 'input::-webkit-slider-thumb { width: 9px }'), /own fields/);
  says(root('<label>Size <input type="range" id="a"><span>4</span></label>'), /card-rows/);
  says(
    root(
      '<div class="card-rows"><label class="card-row"><span>Size</span><input type="range"><output>4</output></label></div>',
    ),
  );
  says(root('<canvas id="chart"></canvas>'), /hetu\.chart/);
  says(root('<canvas id="doodle"></canvas>'));
  says(root('', '@keyframes spin { to { transform: rotate(1turn) } }'), /spinner/);
  says(`${root('')}<script>c.fillStyle = '#f00'; b.innerHTML = '<button></button>';</script>`);
});

test('there is one tick box, drawn on the browser’s own, and a card that draws its own keeps it', async () => {
  const { framePage } = await import('../../src/custom/made.js'),
    { TICK_CSS } = await import('../../src/people/core.js'),
    own = (code) => framePage(code).includes('class="made-page own-ticks"');
  assert.match(flat(TICK_CSS), /^:where\(:root:not\(\.own-ticks\) input\[type="checkbox"\], \.card-tick\) \{/);
  assert.match(TICK_CSS, /:indeterminate/);
  assert.doesNotMatch(
    deskFile('desk.css'),
    /checkbox"\][^{}]*\{[^{}]*(?:accent-color|appearance)/,
    'the desk draws no other',
  );
  for (const css of [
    'input[type=checkbox] { appearance: none; width: 40px }',
    '.t input { -webkit-appearance: none }',
    'input[type="checkbox"]::before { content: "x" }',
    '.sw:checked::after { left: 1rem }',
  ])
    assert.ok(own(`<style>${css}</style>`), css);
  for (const css of [
    '',
    'input { margin: 0 }',
    'li input:checked + span { color: var(--dim) }',
    '.sw input:checked + i::after { left: 1rem }',
    'select { appearance: none }',
  ])
    assert.ok(!own(`<style>${css}</style>`), css);
  assert.ok(!own('<script>const input = {}; f({ appearance: 1 })</script>'));
  assert.ok(!framePage('<style>input { appearance: none }</style>', 'page').includes('own-ticks'));
});

test('a large, odd stylesheet doesn’t hold up the server while its tick boxes are looked for', async () => {
  const { framePage, MAX_CODE } = await import('../../src/custom/made.js'),
    full = (bit, before = '<style>', after = '') =>
      before + bit.repeat(Math.ceil(MAX_CODE / bit.length)).slice(0, MAX_CODE - before.length - after.length) + after;
  const odd = [
    'input ',
    'input',
    ':checked',
    'checkbox]',
    'input{',
    'input{appearance ',
    ':checked{',
    '{',
    '}',
    'a{}',
    'input,',
    ':checked:',
    ':checked::befor',
    '/*',
    ' ',
  ].flatMap((bit) => [full(bit), full(bit, '<style>', '</style>'), full(bit, '<style>input{', '}</style>')]);
  odd.push(
    ...['<style', '<style>', '<style>input', '<style>:checked{', '</style', '<style></style>', '>'].map((bit) =>
      full(bit, ''),
    ),
    full(' ', '<style>input{appearance', '}</style>'),
  );
  framePage(odd[0]);
  for (const code of odd) {
    const from = performance.now();
    framePage(code);
    const ms = performance.now() - from;
    assert.ok(ms < 500, `${code.slice(0, 40)}: ${Math.round(ms)} ms`);
  }
  assert.ok(
    framePage(`<style>${'a { color: red } '.repeat(12_000)}input { appearance: none }</style>`).includes('own-ticks'),
    'the last rule of a long one counts too',
  );
  assert.ok(
    framePage('<style>@media (width > 1px) { .t input { color: red; appearance: none } }</style>').includes(
      'own-ticks',
    ),
  );
});

test('nothing inside desk.js hides touch(), which saves a board', () => {
  const code = wholeDesk();
  assert.doesNotMatch(code, /\b(const|let|var)\s[^;\n]*\btouch\s*=/);
});
test('a custom card has the kit’s chart, and names of its own stay free', async () => {
  const { framePage } = await import('../../src/custom/made.js'),
    page = framePage('<p>x</p>');
  assert.doesNotMatch(page, /const { drawChart, [^}]*\} = \{\}|^\s*export /m);
  assert.match(framePage('<p>x</p>', 'page'), /const { drawChart, [^}]*\} = \{\}/);
  for (const [, code] of page.matchAll(/<script>([\s\S]*?)<\/script>/g)) assert.doesNotThrow(() => new Function(code));
  const { drawChart } = await import('../../desk/shared/kit.js');
  assert.equal(typeof drawChart, 'function');
});
// Popups, Settings and a few cards still draw fields and buttons of their own. This list only ever gets shorter: use a part from guide/card.css instead of adding to it.
const OWN = [
  '.air button',
  '.card-root .invites-tree > button', // a person in the drawing of who invited whom
  '.card-root .invites-tree > button:hover',
  '.card-root .invites-tree > button[aria-selected="true"]',
  '.card-root button.ai-mind',
  '.chat-box > textarea',
  '.chat-list .chat-buttons > button',
  '.chat-list .chat-with',
  '.chat-steps button:hover',
  '.code-file select, .code-run select',
  '.code-find button:not(.icon)',
  '.code-find input',
  '.code-run input',
  '.compute-kinds button', // words or pictures, in a window and not on a card
  '.compute-kinds button[aria-pressed="true"]',
  '.confirm-actions button',
  '.copy-row button',
  '.copy-row button:hover',
  '.dev-tabs button', // the pages of the developer tools, a panel beside a card and not a card
  '.dev-tabs button:hover',
  '.doing-bar button', // the bar that says what the agents do, over the board and not on a card
  '.dress :is(input:where(:not([type="checkbox"])), textarea)',
  '.dress :is(input:where(:not([type="checkbox"])), textarea):disabled',
  '.dress-colours button',
  '.dress-find .search-box input', // finding an icon, in a popup and not on a card
  '.dress-icons button',
  '.dress-icons button:hover',
  '.dress-icons button[aria-checked="true"]',
  '.editor > .card-said button',
  '.editor-past button',
  '.editor-past button:hover',
  '.feedback-form textarea',
  '.xray-give textarea', // what goes to a card's chat, in X-ray's panel and not on a card
  '.keep-form label > :is(input:not([type="checkbox"]), select)',
  '.linked :is(input, textarea), .t-form input:not([type="checkbox"])',
  '.key-form input, .key-form select',
  '.key-form input::file-selector-button',
  '.key-form input[type="file"]',
  '.key-form textarea',
  ':is(.made-asks, .made-said) button',
  ':is(.made-frame, .safe-held) button:where(:not(.icon))',
  '.made-there-row > button', // back to this screen, or to the computer that draws it: in the desk's strip under a custom card, as in .trouble
  '.pane-wait button',
  '.panel li button',
  '.panel li button:hover',
  '.records-row > label > input[aria-invalid="true"]',
  '.records-row > label:not(.records-tick) > input',
  '.search-box input',
  '.search-list li[aria-selected="true"]',
  ':is(.set-form, .travel) :is(input:where(:not([type="checkbox"])), select)',
  ':is(.share-page, .site-look) :is(input:where(:not([type="checkbox"])), textarea)',
  '.site-card .site-ways > button:not(.icon)', // Board or Page: two words that switch a view, in the bar. The kit has no such switch, and no second card needs one yet
  '.site-card .site-ways > button[aria-pressed="true"]',
  '.site-kind button', // the picture or the board, at the top of the window for websites and not on a card
  '.spend .ai-more input',
  ':is(.spend-foot, .trust-list, .ai-lets, .wrong-cards, .wrong-do, .allowed li) button:not([data-icon="info"])',
  ':is(.spend-foot, .trust-list, .ai-lets, .wrong-cards, .wrong-do, .allowed li) button:not([data-icon="info"]):hover',
  '.starts-bar button', // Start, in a bar at the bottom of the board and not on a card
  '.steps-more > button', // what else may be added, in the panel beside “How agents work” and not on a card
  '.steps-more > button:hover',
  '.tab-input',
  '.talk-tabs > button', // Story and Work chat, in the bar of a card's chat
  '.trail > button:not(.icon)', // the way back from a board card, in the desk's bar and not on a card
  '.trail > button:not(.icon):hover',
  '.tries-box .tries-note textarea', // the line a version is saved with: its kind and the field share one frame, in a card's chat
  '.trouble > button:not(.icon)',
  '.trouble > button:not(.icon):hover',
  '.web-where > input',
];
test('Hetu’s own cards don’t draw parts the kit has', () => {
  const kit = read('guide/pressed.css'), // of the guide too, for every button
    rules = [...deskFile('desk.css').matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, on]) => !kit.includes(on.trim()));
  const own = rules
    .filter(
      ([, on, does]) =>
        /border(?:-color)?:|background:/.test(does) &&
        /(?:input|textarea|select|button|table|t[hd]|li)(?![\w-])[^\s>]*$/.test(on.trim()),
    )
    .map(([, on]) => on.trim().replace(/\s+/g, ' '));
  assert.deepEqual([...new Set(own)].sort(), [...OWN].sort());
});
test('a card’s settings scroll on a small card, and its bar stays', () => {
  const css = deskFile('guide/card.css');
  const more = css.match(/^\.card-more \{([^}]*)\}/m)[1],
    body = deskFile('desk.css').match(/^\.pane-body \{([^}]*)\}/m)[1];
  assert.match(more, /flex: 0 1 auto;/);
  assert.match(more, /min-height: 0;/);
  assert.match(more, /overflow-y: auto; overscroll-behavior: none;/);
  assert.match(body, /overflow: clip;/, 'a hidden box still scrolls to a field in it');
  assert.match(
    wholeDesk(),
    /wheel\.turn\(e, at, \(way\) => scrollsIn\(e\.target, ui\.stage, way\)\)/,
    'the wheel over them scrolls them, and doesn’t move the board',
  );
});

test('what a mod draws lies under everything over the board, and a question on a card says it’s one', () => {
  const desk = deskFile('desk.css'),
    z = (c) =>
      Math.max(
        ...[...desk.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
          .filter(([, on, does]) => new RegExp(`\\.${c}(?![\\w-])`).test(on) && /z-index: \d/.test(does))
          .map(([, , does]) => Number(does.match(/z-index: (\d+)/)[1])),
      );
  assert.equal(z('mod-marks'), 1);
  for (const c of [
    'bar',
    'trail',
    'board-set',
    'confirm',
    'spend',
    'picked',
    'tour',
    'judge',
    'ctx',
    'menu',
    'starts-bar',
    'front-panel',
    'wish-panel',
    'wrong-pill',
    'rim',
  ])
    assert.ok(z(c) > 1, c);
  // A button that says yes is in a window (made-sound.js puts its question in the box that made.js marks), or its file marks the place (data-asks) or the card (asking).
  // The parts of made.js are handed its boxes, and put their questions in one that it marks.
  const boxes = [
    ...flat(read('custom/made.js')).matchAll(/\b(\w+) = el\('div', \{ class: 'made-[\w-]+', 'data-asks': ''/g),
  ].map((m) => m[1]);
  assert.ok(boxes.includes('asking') && boxes.includes('ticks'));
  const yes = /class: '[^']*(?:-yes|-allow)\b|'(?:Yes|Yes, once|Allow|Let it run|Trust it)'\)|button\('Allow'/,
    found = [];
  for (const f of deskScripts) {
    const code = flat(read(f));
    if (
      f !== 'custom/made-sound.js' &&
      [...code.matchAll(new RegExp(yes, 'g'))].some((m) =>
        /'button'|button\(/.test(code.slice(Math.max(0, m.index - 250), m.index + 50)),
      )
    ) {
      found.push(f);
      const marked = /^custom\/made-/.test(f) && new RegExp(`\\bfill\\((?:${boxes.join('|')}),`).test(code);
      assert.ok(marked || /'data-asks'|toggle\('asking'|showModal\(\)|from '\.[^']*\/window\.js'/.test(code), f);
    }
  }
  for (const f of [
    'ai-ways.js',
    'ais.js',
    'chat.js',
    'key.js',
    'loop.js',
    'made-shows.js',
    'repo-code.js',
    'send.js',
    'shot.js',
  ])
    assert.ok(
      found.some((x) => x.endsWith(`/${f}`)),
      f,
    );
});

test('a figure in a bar never runs into the buttons', () => {
  const css = deskFile('guide/card.css');
  const rule = /\.card-bar > \.card-figure > b \{[^}]*max-width[^}]*\}/.exec(css)?.[0] || '';
  for (const part of ['max-width: 100%', 'overflow: hidden', 'text-overflow: ellipsis'])
    assert.ok(rule.includes(part), part);
  const info = deskFile('info.js'); // what folds in the script is what goes in the styles
  for (const what of ['.icon:not(.card-go, .ai-mind, .bar-more), .card-info', 'bar-out']) {
    assert.ok(info.includes(what), what);
    assert.ok(css.includes(what), what);
  }
});

test('Less Motion only fades: what grows, shrinks or blurs goes by what it turns off', () => {
  const desk = deskFile('desk.css'),
    calm = desk.match(/^body\.less-motion \{ (.*) \}$/m)[1],
    frames = desk.match(/^@keyframes (?:arrive|leave) \{[\s\S]*?\} ?\n?\}/gm).join('\n');
  for (const v of ['--grown-from', '--shrunk-to', '--blurred']) {
    assert.ok(calm.includes(`${v}: none;`), v);
    assert.ok(frames.includes(`var(${v})`), v);
  }
  assert.doesNotMatch(frames, /scale|translate|blur\(/, 'nothing that’s always there');
  assert.doesNotMatch(desk, /animation: (?:arrive|leave) (?!var\(--(?:comes|card-comes|goes)\))/);
});

test('a photo on a custom card stays inside the card’s own page, so it can’t cover what Hetu asks under it', () => {
  const rules = deskFile('desk.css').match(/^\.made-frame \{[^}]*\}/gm);
  assert.equal(rules.length, 1);
  assert.match(rules[0], /position: relative;.*overflow: hidden; overflow: clip;/);
  assert.match(deskFile('made.js'), /holder = el\('div', \{ class: 'made-frame' \}\)/);
  assert.match(deskFile('made.js'), /holder\.append\(pic\)/);
});

test('a slider by the name of an inlet is asked to say so', () => {
  const card = (more) =>
      `<main class="card-root"><input type="range" id="pull"${more}></main><script>hetu.on('pull', (n) => {});</script>`,
    says = (code) => lookOf(code).filter((x) => x.includes('data-inlet'));
  assert.equal(says(card('')).length, 1);
  assert.deepEqual(says(card(' data-inlet="pull"')), []);
  assert.deepEqual(says(card('').replace("on('pull'", "on('other'")), []);
});

test('a card that waits for its shaders is told how not to', () => {
  const at = (code) =>
    lookOf(`<main class="card-root"></main><script>${code}</script>`).filter((x) => /shaders/.test(x));
  assert.equal(at('gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) stop();').length, 1);
  assert.deepEqual(
    at('if (gl.getProgramParameter(p, k.COMPLETION_STATUS_KHR)) gl.getProgramParameter(p, gl.LINK_STATUS);'),
    [],
  );
});
