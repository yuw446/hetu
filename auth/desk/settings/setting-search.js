// The search in Settings (settings.js): a field over the list of pages. While something is typed, what fits stands in the list's place, and
// choosing it opens its page and marks the setting there. What there is to find is read from the pages' own rows each time, their names, choices and
// explanations, so a new setting is found without a word here. ALSO only adds what people call a thing besides.
import { find } from '../boards/search.js';
import { SERVICES } from '../custom/services.js';
import { icon } from '../shared/icons.js';
import { startIn } from '../shared/typing.js';

/** Other words, for a page or window by its name, and for a setting by its id. */
const ALSO = {
  Board: 'appearance look general preferences 外观 画板',
  'Double-click menu': 'quick ring radial shortcut cards 双击 菜单',
  Modes: 'building playing everyday heavy work focus profile 模式',
  'Hetu’s boards': 'guide welcome starter tutorial restore closed templates',
  Computers: 'device devices mac windows pc linux laptop client app pair download install blender 电脑',
  'Agent instructions': 'prompt rules system luoshu memory tell ai 洛书 指令',
  Claude: 'call routine task answer messages',
  Vouching: 'vouch trust friend friends people know introduce handshake 担保 信任',
  Passkeys: 'password login sign in security fingerprint face touch id 2fa 密码 登录',
  Sites: 'website network internet permission domain block allow fetch 网站',
  Files: 'open with default card app type opens drop file font text sound pd 文件 默认 打开',
  Storage: 'space disk room quota files copies backup full 存储 空间',
  Privacy: 'terms agreement agreed acknowledgement consent policy legal data 隐私 协议',
  Performance: 'server disk memory cpu speed slow monitor 性能',
  Developer: 'dev debug code staging mods 开发',
  'Who runs the AI': 'model provider local claude openai gemini default 模型',
  'Connected apps':
    'connector connectors integration integrations connect link mcp plugin service notion todoist gmail google mail 连接 应用',
  'API keys': 'token secret credential billing 密钥',
  'set-scheme': 'dark light mode night appearance color colour 深色 浅色 主题',
  'set-motion': 'reduce motion effects transitions 动画',
  'set-marks': 'ports inlets outlets dots 图标',
  'set-strong': 'outline contrast frame 边框',
  'set-edge': 'violet border agent presence',
  'set-see': 'screen screenshot privacy permission agent watch',
  'set-sounds': 'audio mute quiet noise effects 声音 静音',
  'set-volume': 'audio loud quiet mute 音量',
  'set-side': 'sidebar tabs top bar navigation 侧边栏',
  'set-links': 'url web address external confirm warn leave browser tab notes 链接',
  'set-stable': 'jump move gaps',
  'set-wheel': 'mouse trackpad zoom pan scrolling 滚轮 缩放',
  'set-safe': 'security lock',
  'set-load': 'fps frame rate memory lag slow',
};
// Words of a question that say nothing about which setting is meant.
const SMALL = new Set(
  'a an the my me i to of in on off for is are do does how where can turn switch set change make enable disable setting settings'.split(
    ' ',
  ),
);
const NARROW = matchMedia('(max-width: 640px)'); // where the list lies over the page (performance.css)
const also = (key) => (Object.hasOwn(ALSO, key) ? ALSO[key] : '');
/** A node's own words, without what its info icon says. */
const wordsOf = (node) => {
  if (!node) return '';
  const copy = node.cloneNode(true);
  for (const x of copy.querySelectorAll('.card-info, small')) x.remove();
  return copy.textContent.replace(/\s+/g, ' ').trim();
};
const all = (node, what) => [...node.querySelectorAll(what)].map((x) => x.textContent).join(' ');

/** Every setting on a page: { name, group, also, about, node }. rows: the page's node, or a few. */
function settingsOn(rows) {
  return [rows]
    .flat()
    .filter(Boolean)
    .flatMap((part) => [...part.querySelectorAll('.set-row, p.set-name')])
    .filter((node) => !node.closest('[hidden]') && !node.closest('.set-form'))
    .map((node) => {
      const what = node.matches('.set-name') ? node : node.querySelector('.set-name, .set-what b, .set-what'),
        id = node.querySelector('[id^="set-"]:not(.card-tip)')?.id || '',
        group = node.closest('.set-group')?.querySelector('h3')?.textContent || '';
      return {
        node,
        name: wordsOf(what),
        group,
        also: `${group} ${also(id)} ${all(node, '.set-way, option')}`,
        about: all(node, '.card-tip, .set-about'),
      };
    })
    .filter((x) => x.name);
}

/** What fits the words, best first. A question's small words don't count, and when nothing has all of the words, one is enough. */
export function seekIn(items, typed) {
  const words = typed.trim().split(/\s+/),
    main = words.filter((w) => !SMALL.has(w.toLowerCase())),
    asked = (main.length ? main : words).join(' ');
  // Two letters begin too many of the words in an explanation.
  const pool = asked.length > 2 ? items : items.map((x) => ({ ...x, about: '', of: x }));
  let found = find(pool, asked);
  if (!found.length && main.length > 1)
    found = [...new Set(main.filter((w) => w.length > 2).flatMap((w) => find(pool, w)))];
  return found.map((x) => x.of || x);
}

/**
 * The field and what it finds. list: where the names of the pages are, rows: those. pages: { name, icon, rows, load, stop }, open(page): show one, and promises when it's there.
 * doors: the windows of their own: { name, icon, go(from, at) }. hear(text): say it to a screen reader.
 * Answers { node, heard(what, answer), start(instead) }: heard, what the server said is in a window (list-says.js).
 */
export function settingSearch({ el, fill, iconButton, hear, list, rows, page, pages, open, doors }) {
  const inside = { apps: [], keys: [] };
  let looked = false;
  const seek = el('input', {
    type: 'search',
    placeholder: 'Search',
    'aria-label': 'Search settings',
    autocomplete: 'off',
    autocapitalize: 'off',
    autocorrect: 'off',
    spellcheck: 'false',
    enterkeyhint: 'search',
    maxlength: '80',
    oninput: () => show(),
  });
  const clear = iconButton('close', 'Clear the search', () => {
    none();
    startIn(seek);
  });
  clear.hidden = true;
  const node = el('div', { class: 'win-seek' }, el('label', { class: 'search-box' }, icon('search'), seek), clear);

  function items() {
    const on = pages.flatMap((p) => {
      const inIt = settingsOn(p.rows);
      return [
        {
          name: p.name,
          icon: p.icon,
          small: inIt.map((x) => x.name).join(', ') || 'A page of its own',
          also: `${also(p.name)} ${[p.rows]
            .flat()
            .filter(Boolean)
            .map((x) => all(x, '.key-kind, .site-list b'))
            .join(' ')}`,
          go: () => to(p),
        },
        ...inIt.map((x) => ({
          ...x,
          icon: p.icon,
          small: x.group && x.group !== x.name ? `${p.name} · ${x.group}` : p.name,
          go: () => to(p, x),
        })),
      ];
    });
    const windows = doors.flatMap((d) => [
      {
        name: d.name,
        icon: d.icon,
        small: (inside[d.holds] || []).map((x) => x.name).join(', ') || 'A window of its own',
        also: also(d.name),
        go: (from) => d.go(from),
      },
      ...(inside[d.holds] || []).map((x) => ({
        ...x,
        icon: d.icon,
        also: `${also(d.name)} ${d.name}`,
        go: (from) => d.go(from, x.at),
      })),
    ]);
    return [...on, ...windows];
  }

  /** Go to a page, and mark the setting there. The page may be drawn anew as its answer comes, so then it's looked up again by its name. */
  async function to(p, x = null) {
    const there = open(p);
    if (!x) return page.scrollTo?.(0, 0);
    const mark = (row) => {
      row.scrollIntoView({ block: 'center' });
      row.classList.remove('set-found');
      void row.offsetWidth; // so it shows again when it's the same one
      row.classList.add('set-found');
      row.addEventListener('animationend', (e) => e.target === row && row.classList.remove('set-found'));
      startIn(
        row.querySelector(
          '.switch, .set-way[tabindex="0"], select, input, .set-actions :is(a, button), :scope > .plain',
        ),
      );
    };
    if (x.node.isConnected) mark(x.node);
    await there;
    if (x.node.isConnected || p.button.getAttribute('aria-current') !== 'page') return;
    const again = settingsOn(p.rows).find((y) => y.name === x.name && y.group === x.group);
    if (again) mark(again.node);
  }

  /** What's on the pages that weren't opened yet is asked for once, when a search begins. */
  async function look() {
    if (looked) return;
    looked = true;
    await Promise.all(
      pages
        .filter((p) => p.load && p.ahead !== false && p.button.getAttribute('aria-current') !== 'page')
        .map(async (p) => {
          await Promise.resolve(p.load()).catch(() => {});
          if (p.button.getAttribute('aria-current') !== 'page') p.stop?.();
        }),
    );
    show(true);
  }

  function none() {
    seek.value = '';
    show();
  }
  /** again: the same words, with more to find. */
  function show(again = false) {
    const typed = seek.value.trim();
    clear.hidden = !seek.value;
    list.classList.toggle('found', !!typed);
    if (!typed) {
      if (!again) fill(list, rows);
      return;
    }
    const found = seekIn(items(), typed),
      at = again ? [...list.children].indexOf(document.activeElement) : -1,
      shown = again ? list.querySelector('[aria-current]')?.dataset.at : null;
    fill(
      list,
      found.length
        ? found.map((x) => {
            const id = `${x.name}|${x.small}`,
              row = el(
                'button',
                {
                  type: 'button',
                  class: 'win-item',
                  'data-at': id,
                  'aria-current': id === shown ? 'true' : null,
                  onclick: () => {
                    for (const b of list.children) b.removeAttribute('aria-current');
                    row.setAttribute('aria-current', 'true');
                    // On a phone what's found lies over the page.
                    if (NARROW.matches) none();
                    x.go(row.isConnected ? row : seek);
                  },
                },
                icon(x.icon),
                el('span', {}, el('b', {}, x.name), el('small', {}, x.small)),
              );
            return row;
          })
        : el('p', { class: 'win-none' }, 'Nothing in Settings fits that. Try another word.'),
    );
    if (at >= 0) list.children[at]?.focus();
    if (!again) list.scrollTop = 0;
    hear(found.length ? `${found.length} found` : 'Nothing found');
    look();
  }

  const keys = (e) => {
    if (!list.classList.contains('found') || e.isComposing) return;
    const on = [...list.querySelectorAll('.win-item')],
      at = on.indexOf(document.activeElement);
    if (e.key === 'Escape') {
      none();
      seek.focus();
    } else if (e.key === 'ArrowDown') (on[at + 1] || on.at(-1))?.focus();
    else if (e.key === 'ArrowUp') (at > 0 ? on[at - 1] : seek).focus();
    else if (e.key === 'Enter' && at < 0) on[0]?.click();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  seek.addEventListener('keydown', keys);
  list.addEventListener('keydown', keys);

  function heard(what, r) {
    if (what === 'linked')
      inside.apps = [
        ...(r?.apps || []).map((a) => ({ name: a.name, small: 'Connected apps', about: a.host, at: a.id })),
        ...(r?.known || []).map((k) => ({
          name: k.name,
          small: 'Not connected yet',
          about: `${k.about} ${k.host}`,
          at: k.kind,
        })),
      ];
    if (what === 'keys') {
      const have = r?.keys || [];
      inside.keys = [
        ...have.map((k) => ({
          name: SERVICES[k.service]?.name || k.name,
          small: 'API keys',
          about: k.host,
          at: { id: k.id },
        })),
        ...Object.entries(SERVICES)
          .filter(([id]) => !have.some((k) => k.service === id))
          .map(([id, s]) => ({ name: s.name, small: 'No key saved yet', about: s.host, at: { service: id } })),
      ];
    }
    if (seek.value) show(true);
  }
  /** Begin in the field, or after a finger, which would bring up the keyboard, on what's given. */
  function start(instead) {
    startIn(seek);
    if (document.activeElement !== seek) instead.focus();
  }
  return { node, heard, start };
}
