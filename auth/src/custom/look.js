// Where a custom card strays from the card guide (../desk/guide/guide.md), as short lines for the agent that wrote it.
// It only advises: a card that strays still goes on the board. It reads the code as text, so it looks for the plain signs
// and stays quiet when it can't tell.
import { ICONS } from '../../desk/shared/icons.js';
import { joinCardStyles } from '../system/styles.js';
import { MORE_ICONS } from '../../desk/shared/more-icons.js';

const KIT = joinCardStyles().replace(/\/\*[\s\S]*?\*\//g, '');
const PARTS = new Set([...KIT.matchAll(/\.(card-[a-z-]+)/g)].map((m) => m[1])),
  NAMES = new Set([...KIT.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));

const MAX_READ = 32_000; // it's only advice, and tags left open make these patterns slow on more
const PLACE = 'artifact_guide has the parts.';
const attr = (tag, name) =>
  new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')
    .exec(tag)
    ?.slice(1)
    .find((x) => x !== undefined);
const classes = (tag) => (attr(tag, 'class') || '').split(/\s+/);
const some = (list) => [...new Set(list)].slice(0, 4).join(', ');

/** Parts of the kit that the card builds for itself. A rule counts when it draws the thing, not when it only places it. */
function ownParts(css, html, text) {
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
      on: m[1].split(',').map((s) => s.trim()),
      does: m[2],
    })),
    found = [];
  // What a rule is about is the last thing its selector names: "nav button.v:hover" is about a button.
  const styles = (tag, does) =>
    rules.some(
      (r) =>
        does.test(r.does) &&
        r.on.some((s) => new RegExp(`^(?:${tag})(?![\\w-])`, 'i').test(s.split(/[\s>+~]+/).at(-1))),
    );
  const has = (part) => new RegExp(`\\bcard-${part}\\b`).test(text),
    DRAWN =
      /(?:^|[;\s])(?:border(?!-(?:radius|collapse|spacing))[\w-]*|background(?:-color)?|box-shadow|appearance)\s*:/i;
  if ((/<table\b/i.test(html) || styles('table|t[hd]', DRAWN)) && !has('table'))
    found.push(
      `It has a table of its own: put a plain <table> in <div class="card-table">, which has the lines, the head that stays and the scrolling. ${PLACE}`,
    );
  if (styles('li', DRAWN) && !has('list') && !has('pick'))
    found.push(`It draws its own list rows: use card-list, or card-pick when a row is pressed to choose it. ${PLACE}`);
  if (styles('button', DRAWN))
    found.push(
      `It draws its own buttons: a plain <button> has the desk’s look, class="icon" shows an icon, and card-pick holds full-width rows to choose from. ${PLACE}`,
    );
  if (styles('input|textarea|select', DRAWN) || /::-(?:webkit-slider|moz-range)-/i.test(css))
    found.push(
      'It draws its own fields or sliders: leave their borders, backgrounds and thumbs out, and they have the desk’s.',
    );
  if (
    /<input\b[^<>]*type\s*=\s*["']?range[^<>]*>\s*(?:<\/label>\s*)?<(?:span|output|b|small|div)\b(?![^<>]*card-said)/i.test(
      html,
    ) &&
    !has('rows?')
  )
    found.push(
      `A slider with its value beside it is a card-row, several of them in a card-rows: <label class="card-row"><span>Size</span><input type="range"><output>40%</output></label>. ${PLACE}`,
    );
  if (
    /<(?:canvas|svg)\b[^<>]*(?:id|class|aria-label)\s*=\s*["'][^"']*\b(?:chart|graph|plot|sparkline|bars?)\b/i.test(
      html,
    ) &&
    !has('chart')
  )
    found.push(
      `It draws its own chart: hetu.chart(box, numbers) draws a line or bars in a <div class="card-chart">. ${PLACE}`,
    );
  if (/@keyframes[^{]*\{[^}]*\brotate\(/i.test(css) && /spin|load|wait/i.test(css))
    found.push(
      'It has a spinner of its own: set aria-busy="true" on the button that waits, or on the card-empty that says what’s coming.',
    );
  return found;
}

// A button named for something that may not come back. What's made again by itself, like a view, isn't one.
const TAKES =
  /^(?:(?:delete|erase|discard|remove|reset|start over)\b(?!.*\b(?:view|zoom|camera|rotation|position|search|filters?)\b)|(?:clear|empty)(?: (?:it all|all|everything|the (?:list|board|table|log|history))\b|$))/i;
/** What would be lost without a word: a delete or a reset with no undo in the card and no question, or a question the page can't ask. */
function risks(html, text) {
  const code = [...text.matchAll(/<script\b[^<>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).join('\n'),
    found = [];
  if (/\bwindow\.confirm\(|(?<![\w.$])confirm\(/.test(code) && !/\bfunction confirm\b|\bconfirm\s*=/.test(code))
    found.push(
      'It asks with confirm(), which a card can’t open: it answers no at once. Ask on the card, in a card-ask. The page risks in desk_docs has the code.',
    );
  const names = [...html.matchAll(/(<button\b[^<>]*>)([\s\S]*?)<\/button>/gi)].map((m) => ({
      name: (attr(m[1], 'aria-label') || m[2].replace(/<[^<>]*>/g, '')).trim(),
      trash: attr(m[1], 'data-icon') === 'trash',
    })),
    takes = names.find((b) => b.trash || TAKES.test(b.name)),
    trash = /(['"`])trash\1/.test(code);
  if ((takes || trash) && !/\bcard-ask\b|(['"`])undo\1/.test(text))
    found.push(
      `${takes?.name ? `“${takes.name.slice(0, 40)}”` : 'A button with the trash icon'} may take something away with no way back: put an undo beside it, or, when it can’t come back, give it card-risk and ask in a card-ask. The page risks in desk_docs sorts them.`,
    );
  return found;
}

/** Answers a list of lines, empty when nothing stands out. */
export function lookOf(code) {
  const text = String(code)
      .slice(0, MAX_READ)
      .replace(/<!--[\s\S]*?-->/g, ''),
    found = [];
  const css = [...text.matchAll(/<style[^<>]*>([\s\S]*?)<\/style>/gi)]
    .map((m) => m[1])
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  const html = text.replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, '');
  const styles = `${css}\n${[...html.matchAll(/<[a-z][^<>]*>/gi)].map((m) => attr(m[0], 'style') || '').join(';\n')}`;
  const buttons = [...html.matchAll(/(<button\b[^<>]*>)([\s\S]*?)<\/button>/gi)].map((m) => ({
    tag: m[1],
    words: m[2].replace(/<[^<>]*>/g, '').trim(),
  }));

  if (!/\bcard-root\b/.test(code))
    found.push(
      `It doesn’t use Hetu’s card layout: put everything in <main class="card-root">, with a card-look and a card-bar. ${PLACE}`,
    );
  if (buttons.some((b) => !b.words && !attr(b.tag, 'aria-label')))
    found.push('A button that shows no words needs a name: give it an aria-label.');
  if (buttons.some((b) => b.words && !/[\p{L}\p{N}]/u.test(b.words)))
    found.push(
      `A button uses a symbol or emoji: use the icon set, <button class="icon" data-icon="…" aria-label="…">. ${PLACE}`,
    );
  const unknown = [...html.matchAll(/<[a-z][^<>]*>/gi)]
    .map((m) => attr(m[0], 'data-icon'))
    .filter((n) => n && !Object.hasOwn(ICONS, n) && !Object.hasOwn(MORE_ICONS, n));
  if (unknown.length) found.push(`There’s no icon called ${some(unknown)}. ${PLACE}`);
  const noPart = [...html.matchAll(/<[a-z][^<>]*>/gi)]
    .flatMap((m) => classes(m[0]))
    .filter((c) => /^card-/.test(c) && !PARTS.has(c) && !css.includes(`.${c}`));
  if (noPart.length) found.push(`There’s no part called ${some(noPart)}, so it does nothing. ${PLACE}`);
  // One with a value to fall back on is fine, and so is one that the card sets itself, in its styles or from its script.
  const noName = [...styles.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)]
    .map((m) => m[1])
    .filter((n) => !NAMES.has(n) && !new RegExp(`${n}\\s*:|['"\`]${n}['"\`]`).test(text));
  if (noName.length)
    found.push(`There’s no colour or size called ${some(noName)}, so that style does nothing. ${PLACE}`);
  if ([...html.matchAll(/<[a-z][^<>]*>/gi)].filter((m) => classes(m[0]).includes('card-bar')).length > 1)
    found.push('It has more than one card-bar: keep one, at the bottom, and put what rarely changes in card-more.');
  if (
    /(?:^|[;{\s])box-shadow\s*:(?!\s*(?:none|inherit|unset|0)\s*(?:[;}]|$))|\b(?:linear|radial|conic)-gradient\(/i.test(
      styles,
    )
  )
    found.push('It has a gradient or a shadow: leave them out, the card is one flat surface.');
  if (buttons.filter((b) => classes(b.tag).includes('card-go')).length > 1)
    found.push('More than one button is the main one (card-go): keep it for the one thing the card is for.');
  if (
    buttons.some(
      (b) =>
        attr(b.tag, 'data-icon') === 'close' && /^(?:clear|empty|erase|reset)\b/i.test(attr(b.tag, 'aria-label') || ''),
    )
  )
    found.push('An X looks as if it closes the card: a button that clears something has data-icon="clear".');
  if (/<h1\b/i.test(html))
    found.push(
      'It has a heading (h1): the card’s title bar shows its name already, so give the room to what it’s for.',
    );
  if (/(?:^|[;{\s])font-family\s*:(?!\s*(?:var\(|inherit|ui-monospace|monospace))/i.test(styles))
    found.push('It sets a font of its own: leave font-family out, and it has the desk’s.');
  const colours = [
    ...styles.matchAll(
      /(?:^|[;{\s])(?:color|background(?:-color)?|border(?:-\w+)*|outline(?:-color)?)\s*:[^;}]*?(#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\([^)]*\))/gi,
    ),
  ].map((m) => m[1]);
  if (colours.length)
    found.push(
      `It sets colours of its own (${some(colours)}), which may not suit both light and dark: use --fg, --dim, --rule, --surface, --well, --accent and --bad.`,
    );
  if (/@media[^{]*\bwidth\b/i.test(css))
    found.push(
      'It asks the window’s width with @media: use @container card (min-width: 460px), which follows the card.',
    );
  const unmarked = [...html.matchAll(/<input\b[^<>]*>/gi)]
    .filter((m) => /^range$/i.test(attr(m[0], 'type') || '') && !attr(m[0], 'data-inlet'))
    .map((m) => attr(m[0], 'id'))
    .filter((id) => /^[\w-]+$/.test(id || '') && new RegExp(`\\bhetu\\s*\\.\\s*on\\(\\s*['"\`]${id}['"\`]`).test(text));
  if (unmarked.length)
    found.push(
      `The inlet ${some(unmarked)} has a slider by the same name: give it data-inlet="${unmarked[0]}", and it follows what comes in, and shows that a cord sets it.`,
    );
  // Asking for the result makes every card wait, since they share a thread, and a long wait can bring the browser's graphics down.
  if (/\b(?:COMPILE|LINK)_STATUS\b/.test(code) && !/\bCOMPLETION_STATUS_KHR\b/.test(code))
    found.push(
      'It waits for its shaders, which holds up every card and can bring the browser’s graphics down: compile and link them all first, then ask for COMPLETION_STATUS_KHR (KHR_parallel_shader_compile) once a frame, and for the results only when it’s true.',
    );
  found.push(...ownParts(css, html, text), ...risks(html, text));
  return found;
}
