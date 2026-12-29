// File cards: one file each, shown by what fits its kind. The file is kept the way files in notes are (note-files.js), and the
// card stands for a note that holds only that file, so its versions, the bin, search and the backup are the notes' own.
// A PDF or a 3D model is read by a library in a sealed page (src/cards/viewers.js), which gets the bytes and reaches nothing. What it
// answers is checked here, and one that hangs is taken away.
import { comparing } from './compare-item.js';
import { api as ask } from '../shared/api.js';
import { FILE_ICONS } from './file-icons.js';
import { endOf, FETCHED, fitted, kindOf, MOST, MOST_FETCHED, onlyFile, typeOf } from './file-kinds.js';
import { fileMark } from '../notes/markdown.js';
import { dataUrl, tableOf } from './file-shown.js';
import { noteFiles } from '../notes/note-files.js';
import { notYet } from './file-program.js';
import { fileGives } from './file-gives.js';
import { atWork, going, picked, renderRows, saysOf, show as showRender } from './file-render.js';
import { get } from '../shared/parts.js';
import { takeDrop } from '../shared/take-drop.js';
import { MAX_TEXT } from '../cords/patch.js';
import { safe, waitsHere } from '../settings/safe.js';

const VIEWERS = '/desk/viewers/3/'; // the same number as VERSION in src/cards/viewers.js
const BEAT = 3000,
  SILENT = 4,
  SHOWING = 60_000; // ms between asking a viewer whether it's there, how many times it may not answer, and ms it may take to show a file
const LOOK = 4000; // ms between asking how a file does that is open in a program
const IN_PROGRAMS = ['blend', 'png', 'jpg', 'jpeg', 'stl']; // the kinds one may get: src/cards/opened.js has the list for each
const SAFARI_FIRST = '#t=0.1'; // it shows a video's first picture only when it's asked for a moment of it
const ID = /^\/desk\/files\/([0-9a-f]{16})\//;

const call = async (path, options = {}) => {
  try {
    const r = await ask(`/desk/api${path}`, options);
    return { ok: r.ok, status: r.status, ...(await r.json().catch(() => ({}))) };
  } catch {
    return { ok: false, status: 0, error: 'You seem to be offline.' };
  }
};
const size = (n) =>
  n >= 1048576 ? `${(n / 1048576).toFixed(n >= 10485760 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
const count = (n, one) => `${n.toLocaleString()} ${one}${n === 1 ? '' : 's'}`;
// In a browser that runs the sealed page in the desk's own process, a file made to hang it could freeze the desk, and again at
// each visit. So a file being opened is noted, and one that didn't finish waits for a press (as custom cards do, made.js).
const startKey = (id) => `hetu-file-start:${id}`;
const mark = (id, on) => {
  try {
    if (on) localStorage.setItem(startKey(id), '1');
    else localStorage.removeItem(startKey(id));
  } catch {}
};
const marked = (id) => {
  try {
    return !!localStorage.getItem(startKey(id));
  } catch {
    return false;
  }
};
const WHY = {
  'too big': 'This file asks for more memory than is safe to give, so it isn’t shown.',
  'needs other files': 'This model is in several files, and only one is here. Save it as one .glb file instead.',
  'took too long': 'This file took too long to open.',
  'No password given': 'This PDF has a password, so it can’t be shown here.',
};

/** h: the desk's helpers. set(id, change): keep this with a card, wherever its board is now. there(id): whether it's still on a
 *  board. beside(id, note, title): show that note's file beside this card. told(): some card's text is new. gives: for the pictures and sounds that go out (file-gives.js). heal(): start the custom cards that don't answer again. */
export function makeFiles(h, { set, there, told, heal, beside, gives }) {
  const { el, fill, iconButton, icon } = h,
    files = noteFiles(h),
    out = fileGives(gives);
  const views = new Set(),
    coming = new Map(),
    texts = new Map(), // the cards drawn; a card's id → its file on the way; its text
    holds = new Map(); // a card's id → its file, { id, name, type, url }, for a File socket
  const { night } = h;
  night.addEventListener('change', () => {
    for (const v of views) v.port?.postMessage({ dark: night.matches });
  });
  addEventListener('pagehide', () => {
    for (const v of views) if (v.showing) mark(v.id, false);
  });
  /** One is taken away because it doesn't answer. The browser may run all sealed pages in one process, which that one keeps busy and
   *  which ends only with the last of them. So the others that don't answer go too, all before any comes back, and then open again. */
  function fell(v, text) {
    const others = [...views].filter((x) => x !== v && x.port && x.missed > 1);
    for (const x of [v, ...others]) x.close();
    v.stopped(text);
    heal();
    for (const x of others) x.draw();
  }
  setInterval(() => {
    const busy = [...views].some((v) => v.showing); // opening a big file may keep them all waiting, and has its own limit
    for (const v of [...views]) {
      if (!v.root.isConnected) {
        if (v.was) {
          v.close();
          views.delete(v);
        }
        continue;
      }
      v.was = true;
      if (!v.port || document.hidden) {
        v.missed = 0;
        continue;
      }
      if (++v.missed > SILENT && !busy) fell(v, 'This file stopped answering.');
      else v.port?.postMessage({ ping: true });
    }
  }, BEAT);
  const redraw = (id) => {
    for (const v of [...views]) if (v.id === id) v.draw();
  };

  function view(p) {
    const look = el('div', { class: 'card-look full file-look' }),
      said = el('span', { class: 'card-said', role: 'status' }),
      bar = el('div', { class: 'card-bar' });
    const root = el('div', { class: 'card-root file-card' }, look, bar),
      v = {
        id: p.id,
        root,
        draw,
        close,
        stopped,
        missed: 0,
        port: null,
        showing: false,
        was: false,
        has: (change) => {
          now = { ...now, ...change };
        },
      };
    let turn = 0,
      elsewhere = null,
      asking = 0,
      facts = '',
      panel = null,
      frame = null,
      slow = 0,
      seen = null,
      now = p,
      fit = null;
    views.add(v);
    draw();
    return root;

    /** Everything that stands in for the file: a line, and maybe a button. */
    function instead(text, ...more) {
      fill(look, el('div', { class: 'card-off' }, el('p', {}, text), ...more));
    }
    function stopped(text) {
      said.textContent = '';
      instead(
        text,
        iconButton('replay', 'Open it again', () => draw({ force: true }), { class: 'icon card-start' }),
      );
    }
    function close() {
      if (v.showing) mark(p.id, false);
      clearTimeout(slow);
      clearTimeout(asking);
      seen?.disconnect();
      removeEventListener('message', hello);
      v.port?.close();
      frame?.remove();
      v.port = frame = seen = null;
      v.showing = false;
      v.missed = 0;
    }
    function hello(e) {
      if (!frame || e.source !== frame.contentWindow || e.origin !== 'null' || e.data?.hetu !== 'viewer' || !e.ports[0])
        return;
      v.port?.close();
      v.port = e.ports[0];
      v.missed = 0;
      fit?.(v.port);
    }

    async function draw({ force = false } = {}) {
      const mine = ++turn,
        here = () => mine === turn;
      close();
      out.show(p.id, null);
      const inPrograms = !!panel?.classList.contains('file-programs');
      panel?.remove();
      panel = null;
      fill(bar);
      said.textContent = facts = '';
      bar.hidden = true;
      const way = coming.get(p.id);
      if (way) return fill(look, el('div', { class: 'file-coming' }, way.node));
      if (!now.piece) return choose();
      fill(look, el('p', { class: 'card-empty', 'aria-busy': 'true' }, 'Getting the file…'));
      const [r, kept] = await Promise.all([call(`/notes/${now.piece}`), call(`/filed/${now.piece}`)]);
      if (!here()) return;
      const f = r.ok && onlyFile(r.note.body);
      if (!r.ok && r.status !== 404) return stopped(r.error || 'The file can’t be reached just now.');
      if (!f)
        return instead(
          r.ok
            ? 'The note this file is in has other things in it now. You can find it under + as a note.'
            : 'This file is gone.',
        );
      if (r.note.binned) return instead('This file is in the bin, with your notes.');
      const kind = kindOf(f.name),
        url = f.href.split('#')[0],
        file = ID.exec(url)[1],
        most = MOST[kind];
      if (kind !== now.file || r.note.title !== now.title) {
        now = { ...now, file: kind, title: r.note.title };
        set(p.id, { file: kind, title: r.note.title });
      }
      const same = holds.get(p.id)?.id === file;
      if (!same) holds.set(p.id, { id: file, name: f.name, type: typeOf(f.name), url });
      if (kept.ok && kept.file === file) texts.set(p.id, kept.text);
      if (!same || texts.has(p.id)) told();
      const down = iconButton('download', 'Download', () => el('a', { href: url, download: f.name }).click());
      v.note = r.note;
      const always = [down, share(f, url), older()].filter(Boolean);
      let opener = null; // the button for programs, or the grey one in its place
      bar.hidden = false;
      fill(bar, ...always, said);
      const say = (...words) => {
        facts = words.filter(Boolean).join(', ');
        tellPrograms();
      };
      if (IN_PROGRAMS.includes(endOf(f.name)))
        programs(f.name, file, inPrograms, (button) => {
          if (!here()) return;
          if (opener) {
            always[always.indexOf(opener)] = button;
            opener.replaceWith(button);
          } else {
            always.push(button);
            said.before(button);
          }
          opener = button;
        });
      const words = async (text) => {
        const t = await fitted(file, text);
        if (!here()) return;
        texts.set(p.id, t.text);
        told();
        said.title =
          t.text.length < text.trimEnd().length ? `The first ${count(t.text.length, 'character')} go out as text` : '';
        if (kept.ok && (kept.file !== file || kept.text !== t.text))
          call(`/filed/${now.piece}`, { method: 'PUT', headers: { 'content-type': 'application/gzip' }, body: t.body });
      };

      if (kind === 'other') {
        instead(
          endOf(f.name) === 'blend'
            ? 'Hetu can’t show .blend files. Open it in Blender with the button below, or download it.'
            : endOf(f.name) === 'pd'
              ? 'A Pure Data patch. “Open with” in this card’s menu plays it.'
              : endOf(f.name)
                ? `Hetu can’t show .${endOf(f.name)} files yet. Its File socket gives it to a custom card, or you can download it.`
                : 'Hetu can’t show this kind of file. Its File socket gives it to a custom card, or you can download it.',
        );
        return;
      }
      const cant = () => instead('This browser can’t show this file. You can download it.');
      const picture = (src, failed = cant) => {
        const img = el('img', {
          src,
          alt: f.name,
          decoding: 'async',
          draggable: 'false',
          onerror: () => here() && failed(),
        });
        img.addEventListener('load', () => here() && out.show(p.id, img));
        fill(look, img);
      };
      if (kind === 'image' && !FETCHED.has(endOf(f.name))) return picture(url);
      if (kind === 'video') {
        const video = el('video', {
          src: `${url}${SAFARI_FIRST}`,
          controls: true,
          preload: 'metadata',
          playsinline: true,
          'aria-label': f.name,
          onerror: cant,
        });
        fill(look, video);
        return out.show(p.id, video);
      }
      if (kind === 'audio') {
        const box = el('div', { class: 'file-coming' }, files.draw(f));
        fill(look, box);
        return out.show(p.id, box.querySelector('audio'));
      }

      // The rest is fetched whole, so only once the card is in view, or a cord takes how it looks, and only up to a size.
      if (!FETCHED.has(endOf(f.name)))
        await new Promise((go) => {
          seen = new IntersectionObserver((all) => {
            if (all.some((x) => x.isIntersecting)) {
              seen?.disconnect();
              go();
            }
          });
          seen.observe(root);
          if (kind === 'model') out.whenAsked(p.id, go);
        });
      if (!here()) return;
      const at = most ?? MOST_FETCHED; // the most it may weigh
      const fetched = async () => {
        const got = await fetch(url).catch(() => null);
        if (!got?.ok) {
          got?.body?.cancel();
          return got?.status === 404 ? { gone: true } : null;
        }
        const long = Number(got.headers.get('content-length'));
        if (long > at) {
          got.body?.cancel();
          return { long };
        }
        const blob = await got.blob().catch(() => null);
        return blob && (blob.size > at ? { long: blob.size } : { blob });
      };
      const missing = (x) => {
        if (x?.long) {
          say(size(x.long));
          instead(
            `This file is ${size(x.long)}, and Hetu shows ${kind === 'pdf' ? 'PDFs' : kind === 'model' ? '3D models' : kind === 'table' ? 'tables' : kind === 'image' ? 'these photos' : kind === 'drawing' ? 'drawings' : 'text'} up to ${size(at)}. You can download it.`,
          );
        } else if (x?.gone) instead('This file is gone.');
        else stopped('The file didn’t come. Check your connection.');
      };

      if (kind === 'image' || kind === 'drawing') {
        const x = await fetched(),
          text = kind === 'drawing' ? await x?.blob?.text() : '',
          src = x?.blob && (await dataUrl(new Blob([x.blob], { type: typeOf(f.name) })));
        if (!here()) return;
        if (!src) return missing(x);
        say(size(x.blob.size));
        // As an <img>, a drawing's own scripts don't run and it can ask for nothing.
        picture(src, () =>
          kind === 'drawing'
            ? cant()
            : instead('Only Safari shows HEIC photos. Save it as JPEG to see it here and use its picture.'),
        );
        return kind === 'drawing' ? words(text) : undefined;
      }
      if (kind === 'text' || kind === 'table') {
        const x = await fetched(),
          text = await x?.blob?.text();
        if (!here()) return;
        if (text === undefined) return missing(x);
        if (kind === 'text') {
          const m = await get('custom/code.js').catch(() => null);
          if (!here()) return;
          if (!m) return stopped('The file didn’t come. Check your connection.');
          const code = m.makeCode(h, { label: f.name, fixed: true, name: f.name });
          fill(look, code.root);
          code.set(text);
          say(count(text.trimEnd().split('\n').length, 'line'), size(x.blob.size));
        } else {
          const t = tableOf(el, text, f.name);
          if (!t) return instead('This table is empty.');
          fill(look, t.node);
          say(
            t.rows > t.shown
              ? `The first ${count(t.shown, 'row')} of ${t.rows.toLocaleString()}`
              : count(t.rows, 'row'),
            size(x.blob.size),
          );
        }
        return words(text);
      }

      // In safe mode a library reads a file only after a press, for this very file: a new version asks again.
      if (!safe.may(`file ${p.id}`, { code: url }))
        return fill(
          look,
          waitsHere(h, {
            says: 'Not open. Safe mode is on.',
            button: 'Open it',
            rows: [
              ['File', f.name],
              ['Opens in', 'a sealed viewer, with no network'],
            ],
            onclick: () => {
              safe.agree(`file ${p.id}`, { code: url, name: f.name });
              draw({ force: true });
            },
          }),
        );
      if (marked(p.id) && !force)
        return instead(
          'This file didn’t finish opening last time.',
          iconButton('play', 'Open it', () => draw({ force: true }), { class: 'icon card-start' }),
        );
      const view = el('canvas', { hidden: true }); // how a 3D model looks now, for the cords (file-gives.js)
      const failed = (why) => {
        close();
        instead(
          WHY[why] || 'This file can’t be shown. It may be damaged, or of a newer kind. You can still download it.',
        );
      };
      /** A viewer's page is there. It comes again when the card is moved to another place in the page, and gets the file again. */
      fit = async (port) => {
        const x = await fetched();
        if (!here() || v.port !== port) return;
        if (!x?.blob) {
          close();
          return missing(x);
        }
        const bytes = await x.blob.arrayBuffer();
        if (!here() || v.port !== port) return;
        let read = false; // its words come once for each time it's shown
        v.showing = true;
        mark(p.id, true);
        const late = () => {
          if (!v.showing) return;
          if (document.hidden) {
            slow = setTimeout(late, SHOWING);
            return;
          }
          fell(v, WHY['took too long']);
        };
        clearTimeout(slow);
        slow = setTimeout(late, SHOWING);
        port.onmessage = ({ data }) => {
          v.missed = 0;
          if (!data || typeof data !== 'object' || v.port !== port) return;
          if (data.failed) return failed(String(data.failed));
          if (data.dropped) {
            close();
            return stopped('Too many 3D cards are open at once.');
          }
          if (typeof data.text === 'string') {
            if (!read) {
              read = true;
              words(data.text.slice(0, MAX_TEXT));
            }
            return;
          }
          if (data.view instanceof ImageBitmap) {
            if (kind === 'model' && Math.max(data.view.width, data.view.height) <= 1280 && !view.wait) {
              view.wait = true; // one that sends without end gets no more than the screen can show
              requestAnimationFrame(() => {
                view.wait = false;
              });
              if (!view.isConnected) look.append(view);
              out.turned(p.id, view, data.view);
            }
            return data.view.close();
          }
          if (!data.shown) return;
          clearTimeout(slow);
          v.showing = false;
          mark(p.id, false);
          say(String(data.shown.says ?? '').slice(0, 80), size(x.blob.size));
          const press = (i, label, what) => iconButton(i, label, () => v.port?.postMessage({ press: what }));
          fill(
            bar,
            ...always,
            ...(kind === 'pdf'
              ? [press('plus', 'Larger', 'closer'), press('minus', 'Smaller', 'away')]
              : [press('aim', 'Back to the start', 'home')]),
            said,
          );
          look.querySelector('.card-empty')?.remove();
        };
        port.postMessage({ dark: night.matches, show: { bytes, kind: endOf(f.name), dark: night.matches } }, [bytes]);
      };
      frame = el('iframe', {
        src: `${VIEWERS}${kind}`,
        title: f.name,
        sandbox: 'allow-scripts',
        referrerpolicy: 'no-referrer',
        class: 'file-frame',
      });
      addEventListener('message', hello);
      fill(look, el('p', { class: 'card-empty', 'aria-busy': 'true' }, 'Opening the file…'), frame);
      slow = setTimeout(() => {
        if (here() && !v.port) {
          close();
          stopped('The viewer didn’t come. Check your connection.');
        }
      }, SHOWING);
    }

    /** Hand the file to another app on this device, by the device's own list of apps. Null where there's none, or it doesn't take
     *  this kind of file. A browser opens that list only right after a press, so when the file took too long to come it asks for another. */
    function share(f, url) {
      let file = null,
        busy = false;
      const can = (x) => {
        try {
          return !!navigator.canShare?.({ files: [x] });
        } catch {
          return false;
        }
      };
      if (!can(new File(['x'], f.name, { type: typeOf(f.name) }))) return null;
      return iconButton('share', 'Share to another app', async () => {
        if (busy) return;
        busy = true;
        const was = said.textContent,
          had = !!file,
          tell = (text) => {
            if (said.isConnected) said.textContent = text;
          };
        try {
          if (!file) {
            tell('Getting the file…');
            const got = await fetch(url).catch(() => null),
              blob = got?.ok ? await got.blob().catch(() => null) : null;
            if (!blob) return tell('The file didn’t come. Try again.');
            file = new File([blob], f.name, { type: typeOf(f.name) });
          }
          await navigator.share({ files: [file] });
          tell(was);
        } catch (e) {
          tell(
            e?.name === 'NotAllowedError'
              ? had
                ? 'Can’t share it here. Download it.'
                : 'Press Share once more to send it.'
              : e?.name === 'AbortError'
                ? was
                : 'This device can’t share it.',
          );
        } finally {
          busy = false;
        }
      });
    }

    /** Only one of the card's panels is open at a time. */
    function closed() {
      panel?.remove();
      panel = null;
      for (const b of bar.querySelectorAll('[aria-expanded]')) b.setAttribute('aria-expanded', 'false');
    }
    /** What the file is doing in a program on one of this person's computers, or what is in it. */
    function tellPrograms() {
      const n = elsewhere?.now;
      said.textContent =
        n?.state === 'asking'
          ? `Asking at ${n.computer}`
          : n?.state === 'open'
            ? `Open in ${n.program}`
            : saysOf(elsewhere?.render) || facts;
    }
    /** Open it in a program on a computer of this person's that has the Hetu app (src/cards/opened.js). show(button): it's ready, or grey
     *  while no program can be reached, and then it says what to do. Hetu asks again when the pointer comes back to the card. */
    async function programs(name, file, again, show) {
      const mine = turn,
        here = () => mine === turn,
        at = `/opened?note=${now.piece}&name=${encodeURIComponent(name)}&file=${file}`,
        put = (...a) => beside(p.id, ...a);
      elsewhere = null;
      root.onpointerenter = null;
      const got = await call(at);
      if (!here()) return;
      atWork(root, got.render);
      showRender(call, got.render, put);
      if (!got.ok || (got.why && !['asking', 'open'].includes(got.now?.state))) {
        const since = Date.now();
        if (got.ok) show(notYet(h, got.why, p.id));
        root.onpointerenter = () => {
          if (here() && Date.now() - since > LOOK) programs(name, file, false, show);
        };
        return;
      }
      elsewhere = got;
      const button = iconButton('open', 'Open in a program', () =>
        panel?.classList.contains('file-programs') ? shut() : open(),
      );
      const keys = (e) => {
        if (e.key === 'Escape' && panel) {
          e.stopPropagation();
          shut();
          button.focus();
        }
      };
      const shut = () => {
        panel?.remove();
        panel = null;
        button.setAttribute('aria-expanded', 'false');
      };
      let list = null,
        wrong = '';
      button.addEventListener('keydown', keys);
      button.setAttribute('aria-expanded', 'false');
      show(button);
      tellPrograms();
      wait();
      if (again) open();

      function open() {
        closed();
        list = el('ul', { class: 'card-list' });
        panel = el('div', { class: 'file-versions file-programs', onkeydown: keys }, list);
        look.append(panel);
        button.setAttribute('aria-expanded', 'true');
        rows();
      }
      function rows() {
        if (!list?.isConnected) return;
        const { to, now: n } = elsewhere,
          busy = ['asking', 'open'].includes(n?.state),
          row = (first, more, ...rest) =>
            el('li', {}, el('span', {}, first, more ? el('small', {}, more) : null), ...rest);
        const saves = n?.saves
          ? `${count(n.saves, 'save')} came back, the last at ${new Date(n.at).toLocaleTimeString([], { timeStyle: 'short' })}`
          : 'What you save there comes back as a new version. “Save As” doesn’t.';
        fill(
          list,
          wrong || (!busy && n?.problem)
            ? el('li', {}, el('span', { class: 'bad', role: 'alert' }, wrong || n.problem))
            : null,
          busy
            ? row(
                n.state === 'asking' ? `Waiting for a yes at ${n.computer}` : `Open in ${n.program} on ${n.computer}`,
                n.state === 'asking' ? 'The Hetu app there asks first.' : saves,
                el('button', { type: 'button', onclick: end }, n.state === 'asking' ? 'Cancel' : 'End'),
              )
            : null,
          busy && n.problem ? el('li', {}, el('span', { class: 'bad', role: 'alert' }, n.problem)) : null,
          busy && n.crossed ? row('The file changed meanwhile. Both are under Content version history.') : null,
          ...(busy
            ? []
            : to.map((x) =>
                row(
                  x.name,
                  x.on ? '' : 'That computer isn’t connected',
                  el(
                    'button',
                    {
                      type: 'button',
                      disabled: !x.on,
                      onclick: (e) => {
                        e.currentTarget.disabled = true;
                        start(x.id);
                      },
                    },
                    'Open',
                  ),
                ),
              )),
          ...renderRows({
            el,
            call,
            note: now.piece,
            r: elsewhere.render,
            mac: to[0]?.name.split(' on ').at(-1),
            beside: put,
            took: (r) => {
              if (r.ok) elsewhere.render = { ...elsewhere.render, now: r.render };
              atWork(root, elsewhere.render);
              took({ ...r, now: elsewhere.now });
            },
          }),
        );
      }
      async function start(id) {
        took(
          await call('/opened', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ note: now.piece, to: id }),
          }),
        );
      }
      async function end() {
        took(await call(`/opened/${elsewhere.now.job}`, { method: 'DELETE' }));
      }
      function took(r) {
        if (!here()) return;
        wrong = r.ok ? '' : r.error || 'That didn’t work. Try again.';
        if (r.ok) elsewhere = { ...elsewhere, now: r.now };
        tellPrograms();
        rows();
        wait();
      }
      /** While it's open there, the card looks for what came back, and shows it. */
      function wait() {
        clearTimeout(asking);
        if (!['asking', 'open'].includes(elsewhere.now?.state) && !going(elsewhere.render)) return;
        asking = setTimeout(
          async () => {
            if (!here() || !root.isConnected) return;
            const r = document.hidden ? null : await call(at);
            if (!here()) return;
            if (r?.ok) {
              const was = elsewhere.now;
              const drawn = elsewhere.render;
              elsewhere = r;
              atWork(root, r.render);
              showRender(call, r.render, put).then(rows);
              if (r.now?.saves && r.now.file !== file && r.now.saves !== was.saves) {
                texts.delete(p.id);
                return redraw(p.id);
              }
              if (JSON.stringify([was, drawn]) !== JSON.stringify([r.now, r.render])) {
                wrong = '';
                tellPrograms();
                rows();
              }
            }
            wait();
          },
          elsewhere.now?.state === 'asking' ? LOOK / 4 : LOOK,
        );
      }
    }

    /** The versions of the file, over the card: a newer one can take its place, and an older one can come back. */
    function older() {
      const button = iconButton('history', 'Content version history', async () => {
        if (panel && !panel.classList.contains('file-programs')) return shut();
        closed();
        const next = ([f]) => f && bring(p.id, f, v.note),
          input = picker(next);
        const list = el(
          'ul',
          { class: 'card-list' },
          el('li', { 'aria-busy': 'true' }, el('span', {}, 'Getting the versions…')),
        );
        const mine = (panel = el(
          'div',
          { class: 'file-versions', onkeydown: keys },
          el('button', { type: 'button', onclick: () => input.click() }, icon('upload'), 'Replace with a new version'),
          comparing.button(p.id),
          input,
          list,
        ));
        look.append(mine);
        takeDrop(mine, { most: 1, take: next });
        button.setAttribute('aria-expanded', 'true');
        const r = await call(`/notes/${v.note.id}/history`);
        if (panel !== mine) return;
        const bad = (text) => el('li', {}, el('span', { class: 'bad', role: 'alert' }, text));
        if (!r.ok) return fill(list, bad(r.error || 'The versions can’t be read just now.'));
        fill(
          list,
          r.versions.map((x, i) => {
            const row = el(
              'li',
              {},
              el(
                'span',
                {},
                x.title,
                el(
                  'small',
                  {},
                  `${new Date(x.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}${[x.name, x.note]
                    .filter(Boolean)
                    .map((t) => `, ${t}`)
                    .join('')}`,
                ),
              ),
              i === 0
                ? el('small', {}, 'Now')
                : iconButton('undo', 'Go back to this one', async (e) => {
                    e.currentTarget.disabled = true;
                    const back = await call(`/notes/${v.note.id}/restore`, {
                      method: 'POST',
                      headers: { 'content-type': 'application/json' },
                      body: JSON.stringify({ version: x.n }),
                    });
                    if (back.ok) {
                      texts.delete(p.id);
                      redraw(p.id);
                    } else if (panel === mine) row.replaceWith(bad(back.error || 'It couldn’t go back just now.'));
                  }),
            );
            return row;
          }),
        );
      });
      const keys = (e) => {
        if (e.key === 'Escape' && panel) {
          e.stopPropagation();
          shut();
          button.focus();
        }
      };
      button.addEventListener('keydown', keys);
      button.setAttribute('aria-expanded', 'false');
      const shut = () => {
        panel?.remove();
        panel = null;
        button.setAttribute('aria-expanded', 'false');
      };
      return button;
    }

    function picker(take) {
      const input = el('input', { type: 'file', hidden: true, onchange: () => take(input.files) });
      return input;
    }
    /** Nothing in it yet. */
    function choose() {
      const input = picker(([f]) => f && bring(p.id, f));
      instead(
        'Drop a file here, or choose one: a PDF, a 3D model, a table, code, a picture, a video or a sound.',
        iconButton('upload', 'Choose a file', () => input.click(), { class: 'icon card-start' }),
        input,
      );
    }
  }

  /** Put a file on a card: it goes to Hetu, and the card shows it once it's there. over: the card's note, when it has a file already.
   *  The new one is that note's next version, so the one before stays. done(): it's kept, and the card has its sockets. */
  function bring(id, file, over = null, done = null) {
    if (!files.add || coming.has(id)) return;
    const on = {
      told() {},
      stuck() {},
      again() {},
      here: async (f) => {
        if (!f) {
          coming.delete(id);
          return redraw(id);
        }
        if (!there(id)) return coming.delete(id);
        await picked(call, f);
        const keep = async () => {
          const body = { title: f.name, body: fileMark(f) },
            headers = { 'content-type': 'application/json' };
          const r = over
            ? await call(`/notes/${over.id}`, {
                method: 'PUT',
                headers,
                body: JSON.stringify({ ...body, version: over.version }),
              })
            : await call('/notes', { method: 'POST', headers, body: JSON.stringify(body) });
          // Someone, or another tab, changed it meanwhile. The one they have just picked goes on top, and theirs is a version too.
          if (r.status === 409 && r.note) {
            over = r.note;
            return keep();
          }
          if (!r.ok) {
            const row = el(
              'span',
              { class: 'note-file file stuck' },
              el(
                'span',
                { class: 'note-row' },
                icon(FILE_ICONS[kindOf(f.name)]),
                el('span', { class: 'note-name' }, f.name),
                el('small', { class: 'bad', role: 'alert' }, r.error || 'It couldn’t be kept just now.'),
                iconButton('replay', 'Try again', keep),
                over
                  ? iconButton('close', 'Keep the one before', () => {
                      coming.delete(id);
                      redraw(id);
                    })
                  : null,
              ),
            );
            coming.set(id, { node: row, stop() {} });
            return redraw(id);
          }
          coming.delete(id);
          texts.delete(id);
          holds.delete(id);
          const change = { piece: r.note.id, title: r.note.title, file: kindOf(f.name) };
          set(id, change);
          for (const v of views) if (v.id === id) v.has(change);
          redraw(id);
          done?.();
        };
        keep();
      },
    };
    coming.set(id, files.add(file, on));
    redraw(id);
  }
  return {
    view,
    bring,
    ...out,
    textOf: (id) => texts.get(id),
    /** The file of a card, { id, name, type, url }, or undefined until it's known. */
    fileOf: (id) => holds.get(id),
    /** A card was taken off the board. */
    gone(id) {
      coming.get(id)?.stop();
      coming.delete(id);
      texts.delete(id);
      holds.delete(id);
      out.show(id, null);
      for (const v of views)
        if (v.id === id) {
          v.close();
          views.delete(v);
        }
    },
  };
}
