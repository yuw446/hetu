// A stack of cards as a program of its own ("Translate to code" in a stack's menu): a folder where each card is an object, its sockets are what it takes
// and gives, the cords are lines of code, and what the cards had saved is a file beside them.
//   - The folder is put together from what's named here, never the board with some things taken out. What doesn't go along is listed, each with its reason,
//     in the window (desk/boards/as-code.js) and in the folder's README.
//   - A custom card's code goes as it is, to the character. It runs in a sealed frame that reaches no address, as on a website (../cards/site-board.js).
//   - Notes, buttons and sliders go as objects of the same kind (as-code/cards.js). Hetu's other cards stay: their code isn't written to stand alone.
//   - A card that's sensitive or private, or that private data reached, stays with all it holds. So does anything with a key or a secret in it.
//   - Whoever runs the folder needs nothing of Hetu. The parts that make it run are the files in as-code/, which go along as they are.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { limitsOf } from '../../desk/cards/number-rules.js';
import { stepOf } from '../../desk/cards/dial-rules.js';
import { ACCENTS, LABELS } from '../../desk/cards/kinds.js';
import { colourCss, isColour } from '../../desk/cards/dress.js';
import { valueOf } from '../../desk/cards/numbers.js';
import { seenIn } from '../../desk/cards/shape-rules.js';
import { portsOf } from '../../desk/cords/patch.js';
import { cardsOf, isFolder } from '../../desk/boards/folder.js';
import { openWords } from '../cards/site-board.js';
import { loads } from '../custom/bring.js';
import { escaped } from '../site/text.js';
import { line, readme } from './as-code-readme.js';
import { unread } from './unread.js';
import { zip } from './zip.js';

const read = (name) => fs.readFileSync(new URL(`as-code/${name}`, import.meta.url), 'utf8');
const LIB = ['board.js', 'cards.js', 'hetu-card.js', 'page.js', 'page.css', 'start.js', 'check.js'],
  FIXED = {
    ...Object.fromEntries(LIB.map((f) => [`lib/${f}`, read(f)])),
    'serve.mjs': read('serve.mjs'),
    'tests/board.test.js': read('board.test.js'),
  };
export const MOST = 24 << 20; // bytes in one folder: it's all in memory at once
const CARRIED = new Set(['text', 'number', 'trigger', 'video']),
  BUILT_IN = { note: 'Note', button: 'Button', slider: 'Slider' },
  DATA = /<script\b[^>]{0,200}\btype\s*=\s*["']?hetu\/data\b/i,
  END = '\n</body></html>'; // of a card's page (framePage in ../custom/made.js)
/** The page reaches only the folder it's in, and the cards' frames get the same rules. */
const RULES =
  "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'self'; form-action 'none'; base-uri 'none'";

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const json = (v) => `${JSON.stringify(v, null, 2)}\n`;
const q = (v) => JSON.stringify(v).replace(/[\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16)}`);
/** An object in code, on one line. */
const object = (o) =>
  `{ ${Object.entries(o)
    .map(([k, v]) => `${/^[a-z_$][\w$]*$/i.test(k) ? k : q(k)}: ${v && typeof v === 'object' ? object(v) : q(v)}`)
    .join(', ')} }`.replace('{  }', '{}');

const TAKEN =
  `board saved last stack await break case catch class const continue debugger default delete do else enum export extends false finally for function if
  implements import in instanceof interface let new null package private protected public return static super switch this throw true try typeof var void while
  with yield arguments eval Board Card HetuCard Note Button Slider Object constructor hasOwnProperty isPrototypeOf propertyIsEnumerable toLocaleString toString valueOf`.split(
    /\s+/,
  );
/** Gives each thing a name that code can use, once. */
function namer() {
  const used = new Set(TAKEN.map((x) => x.toLowerCase()));
  return (words, fallback, big = false) => {
    const parts = String(words)
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .match(/[a-z0-9]+/gi)
      ?.map((w) => w[0].toUpperCase() + w.slice(1)) ?? [fallback];
    let name = parts.join('').slice(0, 40);
    if (/^\d/.test(name)) name = `${fallback}${name}`;
    name = (big ? name[0].toUpperCase() : name[0].toLowerCase()) + name.slice(1);
    let one = name;
    for (let n = 2; used.has(one.toLowerCase()); n++) one = `${name}${n}`;
    used.add(one.toLowerCase());
    return one;
  };
}
const socketOf = (x) => ({
  type: x.type,
  label: line(x.label, 80),
  ...(x.to === undefined ? {} : { from: x.from, to: x.to }),
});
const sockets = (list) => Object.fromEntries(list.filter((x) => CARRIED.has(x.type)).map((x) => [x.name, socketOf(x)]));

/** readNote(email, id): a note's { body }, or null. looksIn(email, text): what in it tells whose it is, as [{ what, at }]. secretIn(email, text): what secret is in it, in words, or ''. host: Hetu's own, whose addresses stay out of notes. */
export function makeAsCode({ desk, made, readNote, secretIn, looksIn = () => [], host = '', now = Date.now }) {
  /** Everything about a stack that the folder is made of, or null without such a stack. */
  async function gather(e, board, stack) {
    const b = desk.list(e).find((x) => x.id === board),
      layout = b?.layout,
      at = new Map((layout?.panes ?? []).map((p) => [p.id, p])),
      folder = at.get(stack);
    if (!isFolder(folder) || folder.board) return null;
    const shut = new Set([
        ...desk.privateCards(e),
        ...desk.rowCards(e),
        ...unread(desk, e).cards,
        ...desk.locks.list(e),
      ]),
      inside = cardsOf(layout, stack),
      isIn = new Set(inside.map((p) => p.id)),
      artifact = new Map(inside.filter((p) => p.app === 'made').map((p) => [p.id, made.get(e, p.made)])),
      nameOf = (p) =>
        shut.has(p.id)
          ? LABELS[p.app] || 'A card'
          : line(p.name || artifact.get(p.id)?.name) || LABELS[p.app] || 'Card';
    const goes = [],
      stays = [];
    /** What of a card goes along, or { why } it stays. */
    async function partOf(p) {
      if (p.empty) return { why: 'It’s empty.' };
      if (shut.has(p.id) || shut.has(stack)) return { why: 'It’s sensitive, or private data reached it.' };
      if (p.off) return { why: 'It’s bypassed on the board.' };
      if (p.app === 'note') {
        const n = p.piece && (await readNote(e, p.piece).catch(() => null));
        if (!n) return { why: p.piece ? 'Its note can’t be read just now.' : 'It’s empty.' };
        const text = openWords(n.body, host),
          secret = secretIn(e, text);
        return secret ? { why: `It has ${secret} in it.` } : { with: { text } };
      }
      if (p.app === 'button') return { with: {} };
      if (p.app === 'slider') {
        const ends = limitsOf(p);
        return { with: { value: valueOf(p), ...ends, step: stepOf(p) } };
      }
      if (p.app !== 'made') return { why: 'It’s built into Hetu, and its code can’t stand alone yet.' };
      const a = artifact.get(p.id);
      if (!a) return { why: 'It has no code any more.' };
      if (a.held || a.untried) return { why: 'It hasn’t run here with this code yet.' };
      if (a.kind !== 'part') return { why: 'It’s a whole page or a React page, which can’t be translated yet.' };
      if (a.hosts.length || p.api) return { why: 'It asks another site or uses a key.' };
      if (DATA.test(a.code)) return { why: 'It has a data part, which runs only in Hetu.' };
      let more;
      try {
        more = loads(a.code).length;
      } catch {
        more = 1;
      }
      if (more) return { why: 'It loads something from another site.' };
      const secret = secretIn(e, a.code);
      if (secret) return { why: `Its code has ${secret} in it.` };
      const page = await made.page(e, a.id, a.version);
      if (!page?.endsWith(a.code + END)) return { why: 'Its page can’t be read just now.' };
      const { state, outs } = made.card(e, p.id),
        kept = state === null ? '' : secretIn(e, JSON.stringify(state)),
        gave = Object.fromEntries(
          portsOf(p)
            .out.filter((x) => x.type === 'text' && typeof outs[x.name] === 'string' && !secretIn(e, outs[x.name]))
            .map((x) => [x.name, outs[x.name]]),
        );
      return {
        a,
        frame: page.slice(0, -(a.code + END).length),
        saved: kept ? null : seenIn(state),
        kept,
        gave,
        with: {},
      };
    }
    for (const p of inside) {
      const r = await partOf(p);
      if (r.why) stays.push({ name: nameOf(p), app: p.app, kind: LABELS[p.app] || 'Card', why: r.why });
      else goes.push({ p, name: nameOf(p), ...r });
    }

    const byId = new Map(goes.map((c) => [c.p.id, c])),
      cords = [],
      left = [],
      openings = new Map(),
      ends = [];
    const socket = (p, side, name) => p && portsOf(p)[side].find((x) => x.name === name);
    const leads = (from, to, seen = new Set()) =>
      from === to ||
      (!seen.has(from) && !!seen.add(from) && cords.some((c) => c.from === from && leads(c.to, to, seen)));
    for (const c of layout.cables) {
      if (!isIn.has(c.from) && !isIn.has(c.to)) continue;
      const from = at.get(c.from),
        to = at.get(c.to),
        out = socket(from, 'out', c.out),
        into = socket(to, 'in', c.in);
      if (!out || !into) continue;
      const says = (why) =>
        left.push({ from: nameOf(from), to: nameOf(to), label: shut.has(to.id) ? '' : line(into.label, 60), why });
      if (isIn.has(c.from) && !isIn.has(c.to)) {
        if (byId.has(c.from) && CARRIED.has(out.type))
          ends.push({ from: c.from, out: c.out, type: out.type, label: line(out.label, 60) });
        continue;
      }
      if (!byId.has(c.to)) continue; // the card it goes to is listed itself
      if (!CARRIED.has(into.type) || into.type !== out.type) {
        says(`Cords of this kind (${into.type}) can’t be translated yet.`);
        continue;
      }
      if (byId.has(c.from)) {
        if (leads(c.to, c.from)) says('It closes a circle.');
        else cords.push(c);
        continue;
      }
      // From a card outside, or one that stays: an open end of the stack, where something else can go in.
      const key = `${c.from} ${c.out}`;
      if (!openings.has(key))
        openings.set(key, {
          from,
          name: nameOf(from),
          label: shut.has(from.id) ? '' : line(out.label, 60),
          is: socketOf({ ...out, label: into.label }),
          last: shut.has(from.id) ? undefined : await lastOf(from, c.out, out.type),
          to: [],
        });
      openings.get(key).to.push(c);
    }
    /** What a card that isn't in the folder gave last, so that the stack has something to start with. */
    async function lastOf(p, out, type) {
      let v;
      if (type === 'number' && p.app === 'slider') return valueOf(p);
      if (type !== 'text') return undefined;
      if (p.app === 'made') v = made.card(e, p.id).outs[out];
      else if (p.app === 'note' && p.piece)
        v = await readNote(e, p.piece).then(
          (n) => n && openWords(n.body, host).trim(),
          () => null,
        );
      return typeof v === 'string' && v && !secretIn(e, v) ? v : undefined;
    }
    return {
      name: line(folder.name || folder.title) || 'Stack',
      board: b,
      goes,
      stays,
      cords,
      left,
      openings: [...openings.values()],
      ends,
    };
  }

  /** The folder: { path: text }. */
  function filesOf(g) {
    const classes = new Map(),
      frames = new Map(),
      big = namer(),
      small = namer(),
      files = {};
    for (const c of g.goes) {
      c.key = small(c.name, 'card');
      if (!c.a) {
        c.Kind = BUILT_IN[c.p.app];
        continue;
      }
      if (!classes.has(c.a.id)) {
        if (!frames.has(c.frame)) frames.set(c.frame, `lib/frames/${frames.size + 1}.html`);
        const Kind = big(line(c.a.name), 'Card', true),
          dir = `cards/${Kind.replace(/(?<=[a-z0-9])(?=[A-Z])/g, '-').toLowerCase()}`,
          ports = portsOf({ ...c.p, controls: undefined }),
          list = (side) =>
            Object.entries(sockets(ports[side]))
              .map(([k, v]) => `\n    ${/^[a-z_$][\w$]*$/i.test(k) ? k : q(k)}: ${object(v)},`)
              .join('');
        classes.set(c.a.id, { Kind, dir, a: c.a });
        files[frames.get(c.frame)] = c.frame;
        files[`${dir}/card.html`] = c.a.code;
        files[`${dir}/index.js`] = `import { HetuCard } from '../../lib/hetu-card.js';

/* Its code is in card.html. */
export class ${Kind} extends HetuCard {
  static called = ${q(line(c.a.name))};
  static code = new URL('./card.html', import.meta.url);
  static frame = new URL('../../${frames.get(c.frame)}', import.meta.url);
  static in = {${list('in')}${list('in') && '\n  '}};
  static out = {${list('out')}${list('out') && '\n  '}};
}
`;
      }
      c.Kind = classes.get(c.a.id).Kind;
    }
    for (const o of g.openings) o.key = small(o.name, 'input');
    const keyOf = new Map(g.goes.map((c) => [c.p.id, c.key])),
      dot = (x) => (/^[a-z_$][\w$]*$/i.test(x) ? `.${x}` : `[${q(x)}]`),
      inlet = (c) => `${keyOf.get(c.to)}.in${dot(c.in)}`;
    const used = [...new Set(g.goes.filter((c) => !c.a).map((c) => c.Kind))].sort();
    const add = g.goes.map((c) => {
      const own = (c.p.controls?.length ? portsOf(c.p).in : []).filter((x) => x.side),
        colour = isColour(c.p.colour) ? colourCss(c.p.colour) : ACCENTS[c.p.app] || '',
        is = [
          `name: ${q(c.name)}`,
          c.a ? `saved: saved.${c.key}` : `...saved.${c.key}`,
          ...(colour ? [`colour: ${q(colour)}`] : []),
          ...(own.length ? [`sockets: ${object(sockets(own))}`] : []),
        ],
        { x, y, w, h } = c.p;
      return `  const ${c.key} = board.add(new ${c.Kind}({ ${is.join(', ')} }), ${object({ x, y, w, h })});`;
    });
    const seen = new Set(),
      outs = g.ends.filter((x) => !seen.has(`${x.from} ${x.out}`) && seen.add(`${x.from} ${x.out}`)),
      outNames = namer();
    files['board.js'] = `import { Board } from './lib/board.js';
${used.length ? `import { ${used.join(', ')} } from './lib/cards.js';\n` : ''}${[...classes.values()].map((c) => `import { ${c.Kind} } from './${c.dir}/index.js';\n`).join('')}
/** The stack as an object: board.in has its open ends, board.out what it gives, and board.named its cards.
 *  saved: what each card had saved (saved.json). last: what last came in from outside (inputs.json). */
export default function stack(saved = {}, last = {}) {
  const board = new Board(${q(g.name)});

  // The cards
${add.join('\n')}
  board.named = { ${g.goes.map((c) => c.key).join(', ')} };
${
  g.cords.length
    ? `
  // The cords between them
${g.cords.map((c) => `  ${keyOf.get(c.from)}.out${dot(c.out)}.plug(${inlet(c)});`).join('\n')}
`
    : ''
}${
      g.openings.length
        ? `
  // What came in from outside
${g.openings.map((o) => `  const ${o.key} = board.opening(${q(o.key)}, ${object(o.is)}, ${Number(o.from.x) || 0});\n${o.to.map((c) => `  ${o.key}.plug(${inlet(c)});`).join('\n')}\n  if (last.${o.key} !== undefined) ${o.key}.give(last.${o.key});`).join('\n')}
`
        : ''
    }${
      outs.length
        ? `
  // What it gave to cards outside
${outs.map((x) => `  board.out.${outNames(`${keyOf.get(x.from)} ${x.out}`, 'out')} = ${keyOf.get(x.from)}.out${dot(x.out)};`).join('\n')}
`
        : ''
    }
  return board;
}
`;
    const pick = (list, fn) => Object.fromEntries(list.map((c) => [c.key, fn(c)]).filter(([, v]) => v !== undefined));
    files['saved.json'] = json(pick(g.goes, (c) => (c.a ? (c.saved ?? undefined) : c.with)));
    files['inputs.json'] = json(pick(g.openings, (o) => o.last));
    files['recorded.json'] = json(pick(g.goes, (c) => (c.gave && Object.keys(c.gave).length ? c.gave : undefined)));
    files['hetu.json'] = json({
      name: g.name,
      made: new Date(now()).toISOString().slice(0, 10),
      cords: g.cords.length + g.openings.reduce((n, o) => n + o.to.length, 0),
      cards: [...classes.values()].map(({ dir, a }) => ({
        file: `${dir}/card.html`,
        name: line(a.name),
        artifact: a.id,
        version: a.version,
        sha256: sha(a.code),
      })),
    });
    const slug =
      g.name
        .toLowerCase()
        .match(/[a-z0-9]+/g)
        ?.join('-')
        .slice(0, 60) || 'stack';
    files['package.json'] = json({
      name: slug,
      version: '1.0.0',
      private: true,
      type: 'module',
      engines: { node: '>=20.11' },
      scripts: { start: 'node serve.mjs', test: 'node --test' },
    });
    const page = (check, title, body) => `<!doctype html>
<html lang="en"${check ? ' data-check' : ''}>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${RULES}">
<title>${title}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:,">
<link rel="stylesheet" href="lib/page.css">
${body}
<p id="error" role="alert"></p>
<script type="module" src="lib/${check ? 'check' : 'start'}.js"></script>
</html>
`;
    const title = escaped(g.name);
    files['index.html'] = page(
      false,
      title,
      `<header><h1>${title}</h1><button type="button" id="again">Start over</button></header>\n<main></main>`,
    );
    files['check.html'] = page(
      true,
      `Check: ${title}`,
      `<header><h1>What the cards give here, beside what they gave in Hetu</h1></header>
<p id="says">The cards are running…</p>
<table><thead><tr><th>Card</th><th>Text</th><th>Here</th></tr></thead><tbody></tbody></table>
<h2>The cards</h2>
<main></main>`,
    );
    files['README.md'] = readme(g, classes);
    return { slug, files: { ...files, ...FIXED } };
  }

  async function build(e, board, stack) {
    const g = await gather(e, String(board), String(stack));
    if (!g) return { status: 404, error: 'That stack isn’t on a saved board.' };
    const { slug, files } = filesOf(g);
    const size = Object.values(files).reduce((n, t) => n + Buffer.byteLength(t), 0);
    // What tells whose it is, for the window to say: in each card, in what came in, and in the names that the README and board.js have.
    const looks = (name, app, texts) => {
        const found = Object.entries(texts).flatMap(([where, t]) =>
          t ? looksIn(e, t).map((x) => ({ where, ...x })) : [],
        );
        return found.length ? [{ name, app, found }] : [];
      },
      looked = [
        ...g.goes.flatMap((c) =>
          looks(c.name, c.p.app, {
            'its code': c.a?.code,
            'what it saved': c.saved && JSON.stringify(c.saved),
            'its words': c.with.text,
            'what it gave last': c.gave && Object.values(c.gave).join('\n'),
          }),
        ),
        ...g.openings.flatMap((o) =>
          looks(o.name, o.from.app, { 'what came in last': typeof o.last === 'string' && o.last }),
        ),
        ...looks('Names in the folder', '', {
          'board.js or the README': `${files['board.js']}\n${files['README.md']}`,
        }),
      ];
    // What a card saved or gave last may change at any moment, and the window doesn't show it. All else has to be as the window showed it.
    const { 'saved.json': _s, 'inputs.json': _i, 'recorded.json': _r, 'hetu.json': _h, ...sure } = files;
    const told = looked.map((x) => [x.name, x.found.map((f) => [f.where, f.what])]);
    return { status: 200, g, looked, slug, files, size, stamp: sha(JSON.stringify([sure, told])) };
  }
  return {
    /** What would go in the folder, for the window. */
    async look(e, board, stack) {
      const { status, error, g, looked, slug, size, stamp } = await build(e, board, stack);
      if (error) return { status, error };
      return {
        status,
        name: g.name,
        file: `${slug}.zip`,
        stamp,
        size,
        goes: g.goes.map((c) => ({
          name: c.name,
          app: c.p.app,
          kind: LABELS[c.p.app] || 'Card',
          ...(c.saved ? { saved: true } : {}),
          ...(c.kept ? { kept: c.kept } : {}),
          ...(c.a?.given ? { given: true } : {}),
        })),
        stays: g.stays,
        looked,
        cords: g.cords.length,
        left: g.left,
        openings: g.openings.map((o) => ({ name: o.name, app: o.from.app, last: o.last !== undefined })),
      };
    },
    /** The folder as a zip, if it's still what the window showed. */
    async make(e, board, stack, stamp) {
      const r = await build(e, board, stack);
      if (r.error) return r;
      if (!r.g.goes.length) return { status: 400, error: 'None of these cards can be translated yet.' };
      if (r.size > MOST)
        return { status: 413, error: `That’s more than ${MOST >> 20} MB. Take some cards out of the stack.` };
      if (r.stamp !== stamp) return { status: 409, error: 'The stack changed meanwhile. Look at it again first.' };
      return {
        status: 200,
        file: `${r.slug}.zip`,
        zip: zip(Object.fromEntries(Object.entries(r.files).map(([k, t]) => [`${r.slug}/${k}`, t]))),
      };
    },
  };
}
