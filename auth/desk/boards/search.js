// The quick search: Enter on the board opens a small box, a few letters find a card, typos and all, and Enter makes it.
// Words that aren't a card's can become a Semantic card's prompt. Below those come cards that are close in meaning (meaning.js).
// The finding comes first and needs no page, so tests can run it.

/** Other words for a card than its name and what's said about it, by its key (kinds() in desk.js). */
import { showWindow } from '../shared/typing.js';
const ALSO = {
  note: 'text write markdown memo page 笔记 便签',
  ai: 'ai claude semantic llm gpt chat prompt 人工智能',
  paint: 'image generate draw paint illustration art ai 画图 生成图片',
  shot: 'video clip film movie generate animate gemini omni ai 视频 生成视频',
  places: 'boxes bounding box layout composition annotate position region mask 位置 构图 标注',
  style: 'art look reference pictures mood palette aesthetic 画风 风格',
  ask: 'confirm approve permission approval',
  if: 'condition yes no branch',
  switch: 'route branch router if',
  chain: 'workflow subpatch',
  arrival: 'new item notification',
  spot: 'detect object vision recognize ai',
  listen: 'speech voice dictation transcribe 听写 语音 说话',
  timer: 'schedule clock every interval cron 定时',
  hook: 'webhook url http api',
  source: 'github repo pull request deploy feed news changes 来源',
  job: 'agent task goal claude code work automate 任务',
  api: 'web api call rest http json request fetch get post put delete endpoint internet service',
  send: 'webhook post url http api slack discord notify outgoing',
  usage: 'tokens cost money spend',
  button: 'press trigger bang 按钮',
  enter: 'input inlet',
  leave: 'output outlet',
  camera: 'camera webcam video selfie face yourself 摄像头 相机 自拍',
  screen: 'share display monitor 屏幕',
  media: 'picture photo upload file movie 图片 视频',
  mic: 'microphone sound audio 麦克风',
  mouse: 'pointer cursor position 鼠标',
  slider: 'number knob value fader 滑块',
  wave: 'lfo oscillator sine 波',
  range: 'invert inverse flip upside down reverse negative scale offset map limit clamp min max number 反转 范围',
  midi: 'keyboard piano roli synth controller',
  synth: 'start synthesizer music instrument patch 合成器',
  piano: 'keyboard notes play piano 键盘 钢琴',
  osc: 'synth wave sine saw square lfo vibrato fm tone 振荡器',
  env: 'synth adsr attack decay sustain release 包络',
  tone: 'synth filter lowpass highpass cutoff resonance 滤波器',
  scope: 'oscilloscope synth waveform graph plot number history 示波器',
  spectrum: 'spectrum analyzer analyser frequency fft pitch tuner synth 频谱',
  pads: 'sampler drum machine mpc finger beat launchpad 打击垫',
  sample: 'sampler record sound audio wav mp3 drum kick snare loop one shot 采样',
  sampler: 'start drum machine beat pads mpc record sample 采样器',
  volume: 'synth speaker output loud gain 音量',
  filter: 'effect video 滤镜',
  site: 'web page publish public online internet click visitors 网站 网页',
  homelight: 'real led strip wled light bar home lamp 灯带 灯',
  lights: 'lamp hue led bar strip smart home room ambient party color colour 灯 灯光',
  capture: 'photo picture screenshot record freeze snapshot 拍照',
  pd: 'pure data patch synth sound puredata',
  file: 'pdf 3d model stl glb obj csv spreadsheet table code document upload attachment viewer 文件 模型',
  feedback: 'tickets bugs reports',
  records: 'table rows data database list spreadsheet columns 表格 数据',
  happen: 'gesture trigger hook when middle click double zoom mark open board shortcut mod 事件 手势',
  act: 'do view zoom reset whole board jump go to theme dark light sound mute shortcut mod 动作',
  flyer: 'invitation party website web page guests event rsvp flyer 邀请函 请柬 派对',
  apppage: 'notion page document connected app wiki read live 页面 笔记 文档',
  routine: 'launch pad launcher start button run agent tidy tabs clean up steps procedure 启动 例行 整理',
  gmail: 'email mail google draft send invitation letter 邮件 草稿 谷歌邮箱',
  system: 'hetu settings mods cursor performance disk memory server computers paired 系统 设置',
  invites: 'people friends members sharing invitation lineage family tree who invited whom 邀请 朋友',
  thoughts: 'garden knowledge tree thought garden ideas subjects 知识 花园',
  inventory: 'inventory invento things stuff boxes belongings stock photos storage 库存 物品 收纳',
  tasks: 'to-do todo list tick reminders today upcoming inbox 待办 任务',
  items: 'invento inventory things stock box shelf photos cards 物品 库存',
  'app:invento': 'inventory items boxes',
  'app:garden': 'thoughts',
  'app:erb': 'herbs medicine formulas 中药',
  'app:todo': 'tasks to-do list',
  paste: 'custom card import chatgpt claude',
};
/** Those words, for a card, or for anything else that brings its own (setting-search.js). */
export const alsoOf = (k) => k.also ?? (Object.hasOwn(ALSO, k.key) ? ALSO[k.key] : '');
const plain = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
const words = (s) =>
  plain(s)
    .split(/[\s,.:;·/’'()-]+/)
    .filter(Boolean);
/** How many letters are wrong, missing, extra or swapped with the next one, from a to b. */
function slips(a, b) {
  let before = [],
    row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        next[j] = Math.min(next[j], before[j - 2] + 1);
    }
    before = row;
    row = next;
  }
  return row[b.length];
}
const swapped = (a, b) => a.length === b.length && a !== b && [...a].sort().join('') === [...b].sort().join('');
/** The slips from a typed word to a card's, or to its beginning while it's still being typed; Infinity for too many. Short words may have few, and Chinese ones none. */
function near(typed, word) {
  if (!/^[a-z]{3,}$/.test(typed) || !/^[a-z]{3,}$/.test(word)) return Infinity;
  const most = typed.length < 7 ? 1 : 2;
  if (typed.length === 3) return swapped(typed, word) && slips(typed, word) === 1 ? 1 : Infinity;
  const starts =
    typed.length < 5
      ? []
      : [-1, 0, 1]
          .map((n) => typed.length + n)
          .filter((n) => n < word.length)
          .map((n) => slips(typed, word.slice(0, n)) + 0.5);
  const off = Math.min(Math.abs(typed.length - word.length) > most ? Infinity : slips(typed, word), ...starts);
  return Math.floor(off) > most ? Infinity : off;
}
/** As fit(), for a word with a typo in it. */
const almost = (typed, k) =>
  Math.min(
    fit(typed, k),
    10 +
      Math.min(
        ...words(k.name).map((w, _, all) => near(typed, w) + (all.length > 1 ? 0.1 : 0)),
        ...words(alsoOf(k)).map((w) => near(typed, w) + 0.25),
      ),
  );
/** How well one typed word fits a card, 0 best; Infinity when it doesn't. */
function fit(typed, k) {
  const name = plain(k.name),
    named = words(k.name),
    also = words(alsoOf(k)),
    about = words(k.about);
  if (name === typed) return 0;
  if (named.includes(typed) || also.includes(typed)) return 1;
  if (name.startsWith(typed)) return 2;
  if (named.some((w) => w.startsWith(typed))) return 3;
  if (also.some((w) => w.startsWith(typed))) return 4;
  if (typed.length > 1 && name.includes(typed)) return 5;
  if (typed.length > 1 && about.some((w) => w.startsWith(typed))) return 6;
  return Infinity;
}
/** The cards that fit all of the words typed, best first; those that fit as well keep the order they came in. Only when none does are typos looked past. */
export function find(cards, query) {
  const typed = words(query),
    whole = plain(query).trim();
  if (!typed.length) return [...cards];
  const by = (how) =>
    cards
      .map((k, i) => ({ k, i, off: plain(k.name) === whole ? -1 : typed.reduce((sum, w) => sum + how(w, k), 0) }))
      .filter((x) => x.off < Infinity)
      .sort((a, b) => a.off - b.off || a.i - b.i)
      .map((x) => x.k);
  const found = by(fit);
  return found.length ? found : by(almost);
}
/** Whether what's typed could be a prompt: a few words, or in Chinese or Japanese a few characters. any: whether a card fits it too. */
export function prompts(query, any) {
  const n = words(query).length,
    signs = (query.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu) || []).length;
  return n >= (any ? 3 : 2) || signs >= (any ? 6 : 4);
}
/** What's listed before anything is typed: the ones made lately, then the ones in the quick menu, then the rest. */
export const inOrder = (all, lately, chosen) =>
  [...new Set([...lately, ...chosen, ...all.map((k) => k.key)])]
    .map((key) => all.find((k) => k.key === key))
    .filter(Boolean);

const ENOUGH = 5; // cards found by their words, and none are looked for by meaning
/** Opens it. cards: in the order to list them, each with when, if a time stands at its end; choose(card): they pressed Enter on it, or clicked it. ask: what makes a prompt of the words, { icon, accent, choose(words) }, or null. title: what the box asks for, lists: what's in it, none: what it says when nothing fits. meaning(): promises what finds cards by meaning, or null. */
export function openSearch({
  el,
  fill,
  icon,
  badge,
  cards,
  choose,
  ask = null,
  meaning = null,
  title = 'Find a card to make',
  lists = 'Cards',
  none: nothing = 'No card fits that. Try another word.',
  words = '',
  restore = document.activeElement,
}) {
  if (document.querySelector('dialog.search')) return;
  let changed = false,
    found = [],
    rows = [],
    at = 0,
    composing = false,
    close = null;
  const list = el('ul', { class: 'search-list', id: 'search-list', role: 'listbox', 'aria-label': lists }),
    none = el('p', { class: 'search-none', role: 'status' });
  const input = el('input', {
    type: 'text',
    role: 'combobox',
    placeholder: title,
    'aria-label': title,
    'aria-expanded': 'true',
    'aria-controls': 'search-list',
    'aria-autocomplete': 'list',
    autocomplete: 'off',
    autocapitalize: 'off',
    autocorrect: 'off',
    spellcheck: 'false',
    enterkeyhint: 'go',
    maxlength: '4000',
  });
  const dialog = el(
    'dialog',
    { class: 'search', 'aria-label': lists === 'Cards' ? 'Make a card' : title },
    el('label', { class: 'search-box' }, icon('search'), input),
    el('div', { class: 'search-found' }, list, none),
  );
  const mark = (i, scroll = true) => {
    at = i;
    for (const [j, row] of rows.entries()) row.setAttribute('aria-selected', String(j === i));
    const row = rows[i];
    if (row) {
      input.setAttribute('aria-activedescendant', row.id);
      if (scroll) row.scrollIntoView({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  };
  const pick = (k) => {
    shut(false);
    if (k.words) ask.choose(k.words);
    else choose(k);
  };
  /** again: the same words, now that cards can be found by meaning too. Those go below, so nothing moves. */
  function show(again = false) {
    const typed = input.value.trim();
    found = find(cards, typed);
    // Words out of a link (links.js) are someone else's, so they're no prompt until they change them.
    if (ask && (!words || changed) && prompts(typed, found.length > 0))
      found.push({ name: 'Use as a prompt', about: typed, icon: ask.icon, accent: ask.accent, words: typed });
    const byName = found.length,
      few = byName - (found.at(-1)?.words ? 1 : 0) < ENOUGH;
    if (typed && close && few)
      found.push(
        ...close(
          cards.filter((k) => !found.includes(k)),
          typed,
          alsoOf,
        ),
      );
    rows = found.map((k, i) =>
      el(
        'li',
        {
          id: `search-${i}`,
          role: 'option',
          class: k.words ? 'search-prompt' : null,
          style: { '--accent': k.accent },
          onclick: () => pick(k),
          onpointermove: () => {
            if (at !== i) mark(i, false);
          },
        },
        badge(k.icon),
        el('span', { class: 'name' }, k.name),
        k.about ? el('span', { class: 'host' }, k.about) : null,
        k.when !== undefined ? el('span', { class: 'search-when' }, k.when) : null,
      ),
    );
    fill(
      list,
      rows.slice(0, byName),
      found.length > byName ? el('li', { class: 'search-near', role: 'presentation' }, 'Close in meaning') : null,
      rows.slice(byName),
    );
    none.textContent = found.length
      ? ''
      : ask && words && !changed
        ? 'No card fits these words from a link.'
        : ask
          ? 'No card fits. Write on to make it a prompt.'
          : nothing;
    if (again) return mark(at, false);
    list.scrollTop = 0;
    mark(0);
  }
  function shut(back = true) {
    if (!dialog.open) return;
    dialog.close();
    setTimeout(() => dialog.remove(), 250); // it fades (desk.css)
    if (!back) document.activeElement?.blur?.();
    else if (restore?.isConnected) restore.focus({ preventScroll: true });
  }
  input.addEventListener('compositionstart', () => {
    composing = true;
  });
  input.addEventListener('compositionend', () => {
    composing = false;
    show();
  });
  input.addEventListener('input', () => {
    changed = true;
    if (!composing) show();
  });
  meaning?.().then((how) => {
    close = how;
    if (how && dialog.open && input.value.trim() && !composing) show(true);
  });
  dialog.addEventListener('keydown', (e) => {
    e.stopPropagation();
    // In Chinese or Japanese, Enter, the arrows and Escape belong to the word being chosen. (Safari ends it before that Enter arrives, with this code.)
    if (e.isComposing || composing || e.keyCode === 229) return;
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (by) {
      e.preventDefault();
      if (found.length) mark((at + by + found.length) % found.length);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      shut();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (!e.repeat && found[at]) pick(found[at]);
    } // not while the Enter that opened it is still held
  });
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    if (!composing) shut();
  });
  dialog.addEventListener('pointerdown', (e) => {
    if (e.target === dialog) shut();
    else if (e.target !== input) e.preventDefault();
  });
  input.value = words;
  document.body.append(dialog);
  show();
  showWindow(dialog, input);
  return dialog;
}
