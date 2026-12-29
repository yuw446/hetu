import { MARK, lineOf } from './caret-mark.js';
import { FILE_URL, render } from './markdown.js';
import { blocks as asMarkdown, whole } from './markdown-out.js';
import { codeView } from './code-copy.js';
import { icon } from '../shared/icons.js';
// The writing box: a note is written in the same shape it's read in, and kept as Markdown. The engine (writer/engine.js,
// which is Tiptap) comes when a note is first pointed at. What's here is ours: the bar, the menus for / and [[, and
// Markdown in and out.

const ENGINE = '/desk/writer/4/engine.js',
  LONGEST = 100_000;
let engine = null;
/** Fetch the engine, once. If it doesn't come, the next call asks again. */
export const ready = (again = 0) =>
  (engine ??= import(again ? `${ENGINE}?again=${again}` : ENGINE).catch((e) => {
    engine = null;
    throw e;
  }));
let tried = 0;

/** Text that's better left as plain Markdown: JSON, which another card may read, and very long notes. */
export const plainOnly = (md) => {
  if (md.length > LONGEST) return true;
  const t = md.trim();
  if (!/^[[{]/.test(t)) return false;
  try {
    JSON.parse(t);
    return true;
  } catch {
    return false;
  }
};

const wiki = (el) => (t) => el('span', { class: 'wiki' }, t);
/** A file, for the engine to take in: it's drawn there. */
const file = (el) => (f) =>
  el('span', { class: 'note-file', 'data-name': f.name, 'data-href': f.href, 'data-shown': String(f.shown) });
/** A note's text as its blocks, each with the lines it was written in. */
export function taken(md, el) {
  const text = String(md || '').replace(/\r\n?/g, '\n'),
    lines = text.split('\n'),
    found = [];
  render(text, {
    onWiki: wiki(el),
    onFile: file(el),
    onBlock: (dom, from, to) => found.push({ dom, from, to: Math.min(to, lines.length) }),
  });
  const lead = found.length
    ? lines
        .slice(0, found[0].from)
        .map((l) => `${l}\n`)
        .join('')
    : text;
  return {
    lead,
    blocks: found.map((b, i) => {
      let to = b.to;
      while (to > b.from + 1 && !lines[to - 1].trim()) to--; // a list can take in the empty line after it
      const next = found[i + 1]?.from ?? lines.length,
        last = i === found.length - 1;
      return {
        dom: b.dom,
        raw: lines.slice(b.from, to).join('\n'),
        after:
          to >= lines.length
            ? ''
            : `\n${lines
                .slice(to, next)
                .map((l, k, all) => (last && k === all.length - 1 ? l : `${l}\n`))
                .join('')}`,
      };
    }),
  };
}

const MAC = /Mac|iP(hone|ad)/.test(navigator.platform || ''),
  KEY = MAC ? '⌘' : 'Ctrl+';
/** The kinds of line, for the bar's first button and the / menu. words: what else finds it. */
const KINDS = [
  {
    name: 'Text',
    icon: 'text',
    words: 'paragraph plain 正文',
    on: (e) =>
      e.isActive('paragraph') && !['bulletList', 'orderedList', 'blockquote', 'table'].some((n) => e.isActive(n)),
    run: (c) => c.clearNodes(),
  },
  ...[1, 2, 3].map((level) => ({
    name: `Heading ${level}`,
    icon: `h${level}`,
    words: `title h${level} 标题`,
    on: (e) => e.isActive('heading', { level }),
    run: (c) => c.clearNodes().setHeading({ level }),
  })),
  {
    name: 'List',
    icon: 'bullets',
    words: 'bullet points 列表',
    on: (e) => e.isActive('bulletList') && !ticks(e),
    run: (c, e) => (ticks(e) ? c.updateAttributes('listItem', { checked: null }) : c.toggleBulletList()),
  },
  {
    name: 'Checklist',
    icon: 'checklist',
    words: 'todo task tick 清单',
    on: (e) => ticks(e),
    run: (c, e) =>
      ticks(e)
        ? c.toggleBulletList()
        : (e.isActive('bulletList') ? c : c.toggleBulletList()).updateAttributes('listItem', { checked: false }),
  },
  {
    name: 'Numbered list',
    icon: 'numbered',
    words: 'ordered 编号',
    on: (e) => e.isActive('orderedList') && !ticks(e),
    run: (c) => c.updateAttributes('listItem', { checked: null }).toggleOrderedList(),
  },
  {
    name: 'Quote',
    icon: 'quote',
    words: 'blockquote 引用',
    on: (e) => e.isActive('blockquote'),
    run: (c) => c.toggleBlockquote(),
  },
  {
    name: 'Code',
    icon: 'code',
    words: 'monospace 代码',
    on: (e) => e.isActive('codeBlock'),
    run: (c) => c.toggleCodeBlock(),
  },
  {
    name: 'Table',
    icon: 'table',
    words: 'grid rows columns 表格',
    on: (e) => e.isActive('table'),
    run: (c, e) => (e.isActive('table') ? c : c.insertTable({ rows: 3, cols: 3, withHeaderRow: true })),
  },
  { name: 'Line', icon: 'minus', words: 'divider rule 分隔线', on: () => false, run: (c) => c.setHorizontalRule() },
];
function ticks(e) {
  const { $from } = e.state.selection;
  for (let d = $from.depth; d > 0; d--)
    if ($from.node(d).type.name === 'listItem') return typeof $from.node(d).attrs.checked === 'boolean';
  return false;
}

/**
 * The writing box for a note. h: the desk's { el, fill, iconButton }. find(words): notes for the [[ menu, as [{ title }].
 * Answers { root, body, bar }: body works as a textarea would (value, disabled, focus(), 'input' events), and bar is the
 * row of buttons, to go at the bottom. things(words): what a word can be linked to (words.js), as [{ label, url, icon, about }]. files: what draws a note's files and brings in new ones (note-files.js); without its
 * add(), there's no adding. body.put(list, at) adds some; body.coming() counts those on their way. body.at(x, y) puts the caret where that point is; body.tick(n) ticks the nth box.
 */
export async function writer(
  h,
  md,
  { find, things = null, files, label = 'Note', placeholder = 'Write here. Type / for a list, a table and more.' },
) {
  const { el, fill, iconButton } = h;
  const { open } = await ready(tried++ && !engine ? tried : 0);
  const was = taken(md, el),
    body = el('div', { class: 'notes-body rich' }),
    pick = el('div', { class: 'writer-pick card-root card-fade', hidden: true });
  const plain = (n) => {
      let m = written.get(n);
      if (!m) written.set(n, (m = n.toJSON()));
      return m;
    },
    written = new WeakMap();
  let menu = null,
    muted = null,
    text = md,
    stale = false;
  const box = open({
    parent: body,
    label,
    placeholder,
    blocks: was.blocks.map((b) => b.dom),
    read: (t) => render(t, { onWiki: wiki(el), onFile: file(el) }),
    plain: asMarkdown,
    key: (e) => onKey(e),
    change: () => {
      stale = true;
      body.dispatchEvent(new Event('input', { bubbles: true }));
    },
    select: () => look(),
    draw: files.draw,
    isFile: (href) => FILE_URL.test(href),
    files: files.add ? (list, at) => body.put(list, at) : null,
  });
  const { editor } = box;
  // ⌘ or Ctrl and a press opens a link, unless Hetu asks first (links-out.js).
  editor.setOptions({
    editorProps: {
      ...editor.options.editorProps,
      nodeViews: { ...editor.view.props.nodeViews, codeBlock: codeView(iconButton) },
      handleClick: (_, at, e) => {
        const a = (e.metaKey || e.ctrlKey) && e.target.closest?.('a[href]');
        if (a && a.dispatchEvent(new CustomEvent('note-link', { bubbles: true, cancelable: true })))
          window.open(a.href, '_blank', 'noopener,noreferrer');
        return !!a;
      },
    },
  });
  was.blocks.forEach((b, i) => {
    b.node = box.opened[i];
  });
  Object.defineProperties(body, {
    value: {
      get: () => {
        if (stale) {
          text = whole(was, box.now(), plain);
          stale = false;
        }
        return text;
      },
    },
    disabled: {
      set: (off) => {
        editor.setEditable(!off, false);
        bar.hidden = off;
      },
    },
  });
  /** Where the caret is in the text: [line, column], or null. */
  body.caret = () => {
    try {
      const now = [];
      editor.state.tr.insertText(MARK, editor.state.selection.head).doc.forEach((n) => now.push(n));
      return lineOf(whole(was, now, plain));
    } catch {
      return null; // on something that isn't text
    }
  };
  body.focus = () => editor.commands.focus(null, { scrollIntoView: false });
  body.at = (x, y) => {
    const p = editor.view.posAtCoords({ left: x, top: y });
    editor.commands.focus(p ? p.pos : 'end', { scrollIntoView: false });
  };
  body.tick = (n) => {
    let k = 0;
    editor.state.doc.descendants((node, pos) => {
      if (typeof node.attrs.checked === 'boolean' && k++ === n)
        editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, null, { ...node.attrs, checked: !node.attrs.checked }));
    });
  };
  // ---------- files ----------
  const coming = new Set();
  /** Each keeps its place in the note, with how far it is, until it's here. One comes at a time. */
  body.put = (list, at) => {
    for (const f of list) {
      const one = files.add(f, {
        told: () => body.dispatchEvent(new Event('coming')),
        here: (attrs) => {
          coming.delete(one);
          if (!editor.isDestroyed) box.settle(one.node, attrs);
          body.dispatchEvent(new Event('coming'));
        },
        stuck: () => {
          coming.delete(one);
          body.dispatchEvent(new Event('coming'));
        },
        again: () => coming.add(one),
      });
      coming.add(one);
      box.hold(one.node, at);
    }
  };
  body.coming = () => coming.size;
  /** How much of what's on its way is here, 0 to 1. */
  body.far = () => {
    let got = 0,
      all = 0;
    for (const c of coming) {
      got += c.got;
      all += c.size;
    }
    return all ? got / all : 1;
  };
  const chooser = files.add
    ? el('input', {
        type: 'file',
        multiple: true,
        hidden: true,
        'aria-label': 'Pictures and files to add',
        onchange: () => {
          const list = [...chooser.files];
          chooser.value = '';
          editor.commands.focus(null, { scrollIntoView: false });
          body.put(list);
        },
      })
    : null;
  body.close = () => {
    menu = null;
    for (const c of coming) c.stop();
    coming.clear();
    editor.destroy();
  };

  // ---------- the bar ----------
  const run = (act) => {
    const c = editor.chain().focus(null, { scrollIntoView: false });
    act(c, editor);
    c.scrollIntoView().run();
  };
  const button = (name, label_, act, on) => {
    const b = iconButton(name, label_, () => act());
    b.on = on;
    return b;
  };
  const kind = (name) => {
    const k = KINDS.find((x) => x.name === name);
    return button(
      k.icon,
      k.name,
      () => run(k.run),
      () => k.on(editor),
    );
  };
  const mark = (name, type, label_) =>
    button(
      name,
      label_,
      () => run((c) => c.toggleMark(type)),
      () => editor.isActive(type),
    );
  const style = button(
    'letters',
    'Kind of text',
    () =>
      menu?.from === 'style' ? shut() : show({ from: 'style', beside: style, items: KINDS.slice(0, 4).map(asItem) }),
    () => editor.isActive('heading'),
  );
  style.setAttribute('aria-haspopup', 'menu');
  const linked = button(
    'link',
    'Link',
    () => (menu?.from === 'link' ? shut() : askLink()),
    () => editor.isActive('link'),
  );
  const first = [
    style,
    mark('bold', 'bold', `Bold (${KEY}B)`),
    mark('italic', 'italic', `Italic (${KEY}I)`),
    kind('List'),
    kind('Checklist'),
    linked,
    chooser
      ? button(
          'clip',
          'Add a picture or file',
          () => chooser.click(),
          () => false,
        )
      : null,
  ].filter(Boolean);
  const more = [
    kind('Numbered list'),
    kind('Quote'),
    mark('strike', 'strike', 'Strike out'),
    kind('Code'),
    kind('Table'),
    kind('Line'),
  ];
  const bar = el('span', { class: 'writer-tools', role: 'toolbar', 'aria-label': 'Formatting' }, first, chooser),
    extra = el('span', { class: 'writer-tools' }, more);
  // Pressing a button leaves the selection, and a phone's keyboard, as they are.
  for (const x of [bar, extra, pick])
    x.addEventListener('mousedown', (e) => {
      if (!e.target.closest('input')) e.preventDefault();
    });
  function look() {
    if (!editor || editor.isDestroyed) return;
    for (const b of [...first, ...more]) {
      const on = !!b.on?.();
      if (b.classList.contains('held') !== on) {
        b.classList.toggle('held', on);
        b.setAttribute('aria-pressed', on);
      }
    }
    if (menu?.from !== 'style' && menu?.from !== 'link') watch();
    else if (menu.from === 'style' && !editor.isFocused) shut();
  }

  // ---------- the menus: / for a kind of line, [[ for another note, and the bar's own ----------
  const kinds = chooser
    ? [
        ...KINDS,
        {
          name: 'Picture or file',
          icon: 'clip',
          words: 'image photo video sound audio attachment upload 图片 照片 视频 文件 附件',
          on: () => false,
          pick: true,
        },
      ]
    : KINDS;
  const asItem = (k) => ({ label: k.name, icon: k.icon, on: k.on(editor), go: () => run(k.run) });
  /** What's being typed before the caret, if it opens a menu: { from: '/' or '[[', words, start, end }. */
  function trigger() {
    const { empty, $from } = editor.state.selection;
    if (!empty || !$from.parent.isTextblock || $from.parent.type.name === 'codeBlock' || editor.isActive('code'))
      return null;
    const before = $from.parent.textBetween(0, $from.parentOffset, '\n', '\ufffc'),
      end = $from.pos;
    const note = /(?:\[\[|【【)([^[\]【】\n]{0,60})$/.exec(before);
    if (note) return { from: '[[', words: note[1], start: end - note[0].length, end };
    const line = /(?:^|\s)\/([\p{L}\d]{0,20}(?: [\p{L}\d]{1,10})?)$/u.exec(before);
    return line ? { from: '/', words: line[1], start: end - line[1].length - 1, end } : null;
  }
  let asked = 0;
  async function watch() {
    const t = editor.isEditable && editor.isFocused ? trigger() : null;
    if (!t) {
      muted = null;
      if (menu) shut();
      return;
    }
    if (muted === `${t.from}${t.start}`) return;
    if (menu?.from === t.from && menu.start === t.start && menu.words === t.words) return;
    const put = (c) => c.deleteRange({ from: t.start, to: editor.state.selection.from });
    if (t.from === '/') {
      const q = t.words.toLowerCase(),
        found = kinds.filter(
          (k) =>
            !q ||
            `${k.name} ${k.words}`
              .toLowerCase()
              .split(' ')
              .some((w) => w.startsWith(q)) ||
            k.name.toLowerCase().startsWith(q),
        );
      // Chrome often shuts its file window at once if it opens while Enter is still being handled: a moment later it stays.
      return found.length
        ? show({
            ...t,
            items: found.map((k) => ({
              ...asItem(k),
              on: false,
              go: () => {
                if (k.pick) {
                  put(editor.chain()).run();
                  setTimeout(() => chooser.click(), 60);
                } else {
                  run(put);
                  run(k.run);
                }
              },
            })),
          })
        : shut();
    }
    const mine = ++asked,
      q = t.words.trim(),
      link = (title) => () => run((c) => put(c).insertContent([{ type: 'wiki', attrs: { title } }]));
    const [notes, known] = await Promise.all([find(q).catch(() => []), q && things ? things(q).catch(() => []) : []]);
    if (mine !== asked || editor.isDestroyed || trigger()?.words !== t.words) return;
    const items = [...new Set(notes.map((n) => n.title))]
      .slice(0, 6)
      .map((title) => ({ label: title, icon: 'note', go: link(title) }));
    for (const x of known.slice(0, 5))
      items.push({
        label: x.label,
        about: x.about,
        icon: x.icon,
        go: () =>
          run((c) =>
            put(c).insertContent([
              { type: 'text', text: x.label, marks: [{ type: 'link', attrs: { href: x.url } }] },
              { type: 'text', text: ' ' },
            ]),
          ),
      });
    if (q && !items.some((x) => x.label.toLowerCase() === q.toLowerCase()))
      items.push({ label: q, about: 'no note by that name yet', icon: 'plus', go: link(q) });
    if (items.length) show({ ...t, items });
    else shut();
  }
  function show(next) {
    menu = { at: 0, ...next };
    if (menu.items) {
      menu.at = Math.max(
        0,
        menu.items.findIndex((x) => x.on),
      );
      fill(
        pick,
        el(
          'ul',
          {
            class: 'card-pick',
            role: 'listbox',
            'aria-label': menu.from === '[[' ? 'Notes and things' : 'Kinds of text',
          },
          menu.items.map((x, i) =>
            el(
              'li',
              { role: 'presentation' },
              el(
                'button',
                {
                  type: 'button',
                  role: 'option',
                  tabindex: '-1',
                  id: `writer-${i}`,
                  'aria-selected': String(i === menu.at),
                  'aria-current': String(i === menu.at),
                  onclick: () => choose(i),
                  onpointermove: () => point(i),
                },
                icon(x.icon),
                el('span', {}, x.label),
                x.about ? el('small', {}, x.about) : null,
              ),
            ),
          ),
        ),
      );
    }
    pick.hidden = false;
    place();
  }
  /** Under the caret, or over it where there's no room; the bar's menus sit on the bar. */
  function place() {
    const base = pick.offsetParent;
    if (!base) return;
    const r = base.getBoundingClientRect(),
      k = r.width / base.offsetWidth || 1,
      w = pick.offsetWidth,
      tall = pick.offsetHeight;
    const c = menu.beside
      ? menu.beside.getBoundingClientRect()
      : editor.view.coordsAtPos(menu.start ?? editor.state.selection.from);
    const left = (c.left - r.left) / k,
      top = (c.top - r.top) / k,
      under = (c.bottom - r.top) / k + 4,
      floor = base.offsetHeight - 4;
    pick.style.left = `${Math.max(8, Math.min(left, base.offsetWidth - w - 8))}px`;
    pick.style.top = `${Math.max(4, menu.beside || (under + tall > floor && top - tall - 4 >= 4) ? top - tall - 4 : Math.min(under, floor - tall))}px`;
  }
  function shut() {
    menu = null;
    asked++;
    pick.hidden = true;
  }
  function point(i) {
    if (!menu?.items || i === menu.at) return;
    pick.querySelectorAll('[role="option"]').forEach((x, k) => {
      x.setAttribute('aria-selected', String(k === i));
      x.setAttribute('aria-current', String(k === i));
    });
    menu.at = i;
  }
  function choose(i) {
    const x = menu?.items?.[i];
    if (!x) return;
    shut();
    x.go();
  }
  /** True when a key was for the menu. */
  function onKey(e) {
    if (!menu?.items || e.isComposing || e.keyCode === 229) return false;
    if (e.key === 'Escape') {
      if (menu.start !== undefined) muted = `${menu.from}${menu.start}`;
      shut();
      e.stopPropagation();
      return true;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const n = menu.items.length;
      point((menu.at + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
      pick.querySelectorAll('[role="option"]')[menu.at].scrollIntoView({ block: 'nearest' });
      return true;
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      choose(menu.at);
      return true;
    }
    return false;
  }
  function askLink() {
    const { from, to, empty } = editor.state.selection,
      now = editor.getAttributes('link').href || '';
    const field = el('input', {
      type: 'url',
      value: now,
      placeholder: things ? 'An address, or a thing’s name' : 'Paste an address',
      'aria-label': 'What the link leads to',
      autocapitalize: 'off',
      spellcheck: 'false',
    });
    const known = el('div', { class: 'card-pick', hidden: true }),
      picked = editor.state.doc.textBetween(from, to, ' ').trim();
    let look = 0;
    /** Things by what's typed, or by the word they picked while nothing is. */
    const offer = async () => {
      const q = field.value.trim() || (now ? '' : picked),
        mine = ++look,
        all = things && q && q.length < 60 && !/[:/]/.test(q) ? await things(q).catch(() => []) : [];
      if (mine !== look || !field.isConnected) return;
      fill(
        known,
        all.slice(0, 5).map((x) =>
          el(
            'button',
            {
              type: 'button',
              onclick: () => {
                field.value = x.url;
                name = x.label;
                set();
              },
            },
            icon(x.icon),
            el('span', {}, x.label, el('small', {}, x.about)),
          ),
        ),
      );
      known.hidden = !all.length;
      place();
    };
    let name = '';
    const set = () => {
      const typed = field.value.trim(),
        href =
          !typed || /^(https?:|mailto:)/i.test(typed)
            ? typed
            : /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(typed)
              ? ''
              : `https://${typed}`;
      if (typed && !href) {
        field.setCustomValidity('Only web and mail addresses work here.');
        field.reportValidity();
        return;
      }
      shut();
      run((c) => {
        c.setTextSelection({ from, to });
        if (now) c.extendMarkRange('link');
        if (!href) c.unsetLink();
        else if (empty && !now)
          c.insertContent({ type: 'text', text: name || href, marks: [{ type: 'link', attrs: { href } }] });
        else c.setLink({ href });
      });
    };
    field.addEventListener('input', () => {
      field.setCustomValidity('');
      name = '';
      offer();
    });
    field.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.isComposing) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        set();
      } else if (e.key === 'Escape') {
        shut();
        body.focus();
      }
    });
    fill(
      pick,
      el(
        'div',
        { class: 'writer-link' },
        field,
        iconButton('check', 'Set the link', set),
        now
          ? iconButton('trash', 'Take the link off', () => {
              field.value = '';
              set();
            })
          : null,
      ),
      known,
    );
    show({ from: 'link', beside: linked });
    field.focus({ preventScroll: true });
    field.select();
    offer();
  }
  body.addEventListener('scroll', () => {
    if (menu?.items && !menu.beside) shut();
  });
  body.addEventListener('keydown', (e) => e.stopPropagation());
  editor.on('focus', look);
  editor.on('blur', () => {
    if (menu?.items) shut();
  });
  look();
  return { body, bar, extra, pick };
}
