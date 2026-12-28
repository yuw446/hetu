import { icon } from '../shared/icons.js';
import { OPEN } from '../shared/api.js';
import { letGrow } from '../shared/page-size.js';
import { showWindow } from '../shared/typing.js';
// The pictures, videos, sounds and other files in notes: how each is drawn, and how a new one gets to Hetu, in parts that
// go on where they stopped. A file's place in a note is a line of Markdown (markdown.js, FILE_URL); Hetu's pieces keep it.

const MB = 1024 * 1024,
  TRIES = 6,
  PATIENCE = 60_000;
const VIDEO = /\.(mp4|m4v|webm|mov)$/i,
  SOUND = /\.(mp3|m4a|wav|ogg|flac)$/i;
const size = (n) =>
  n >= 1000 * MB
    ? `${(n / 1024 / MB).toFixed(1)} GB`
    : n >= 10 * MB
      ? `${Math.round(n / MB)} MB`
      : n >= MB / 10
        ? `${(n / MB).toFixed(1)} MB`
        : `${Math.max(1, Math.round(n / 1024))} KB`;
const time = (s) => {
  const t = Math.round(s),
    two = (n) => String(n).padStart(2, '0');
  return t >= 3600
    ? `${Math.floor(t / 3600)}:${two(Math.floor(t / 60) % 60)}:${two(t % 60)}`
    : `${Math.floor(t / 60)}:${two(t % 60)}`;
};
const SMALL = 320; // px: a picture under this both ways gets no frame
const SWIPE = 48; // px a finger goes for the next picture
const wait = (ms) => new Promise((go) => setTimeout(go, ms));
const kindOf = ({ href, shown }) => {
  const name = href.split('#')[0];
  return shown ? 'image' : VIDEO.test(name) ? 'video' : SOUND.test(name) ? 'audio' : 'file';
};
/** What the address says of it, so its room is kept while it comes: { w, h, n }, n being seconds or bytes. */
const known = (href) => {
  const [, w, h, n] = /#(?:(\d+)x(\d+))?,?(\d+)?$/.exec(href) || [];
  return { w: Number(w) || 0, h: Number(h) || 0, n: Number(n) || 0 };
};

/** h: the desk's { el, fill, iconButton }. Answers { draw(file) }, a file's node, and add(file, on) where files can be added. */
export function noteFiles({ el, fill, iconButton }) {
  const line = (kind, name, ...end) => [icon(kind), el('span', { class: 'note-name' }, name), ...end];
  /** Room for a picture or video of this shape: as wide as the note, in a frame when it's narrower or tall. A small one, like an icon, stays as it is. */
  const shape = (node, w, h) => {
    if (w && h)
      for (const [k, v] of [
        ['--w', `${w}px`],
        ['--shape', `${w / h}`],
      ])
        node.style.setProperty(k, v);
    node.classList.toggle('shaped', !!(w && h));
    node.classList.toggle('small', !!w && w < SMALL && h < SMALL);
    return node;
  };
  const save = (name, url) =>
    el(
      'a',
      { class: 'icon', href: url, download: name, 'aria-label': `Download ${name}`, title: 'Download' },
      icon('download'),
    );

  function draw(f) {
    const kind = kindOf(f),
      url = f.href.split('#')[0],
      { w, h, n } = known(f.href);
    const node = el('span', {
      class: `note-file ${kind}`,
      'data-name': f.name,
      'data-href': f.href,
      'data-shown': String(f.shown),
      contenteditable: 'false',
    });
    /** It didn't come, or this browser can't play it: it's still there to download. */
    const instead = (why) => {
      node.className = 'note-file file';
      fill(
        node,
        ...line(
          kind === 'file' ? 'note' : kind === 'image' ? 'image' : kind === 'video' ? 'camera' : 'music',
          f.name,
          el('small', {}, why),
          save(f.name, url),
        ),
      );
    };
    if (kind === 'image') {
      const img = el('img', {
        src: url,
        alt: f.name,
        loading: 'lazy',
        decoding: 'async',
        draggable: 'false',
        onerror: () => instead('Can’t be shown'),
        onload: () => {
          if (!w) shape(node, img.naturalWidth, img.naturalHeight);
        },
      });
      node.append(
        img,
        iconButton('expand', `Look at ${f.name}`, () => large(node)),
      );
      node.addEventListener('click', (e) => {
        if (!node.closest('.writer-text') && !e.target.closest('button')) large(node);
      });
      return shape(node, w, h);
    }
    if (kind === 'video') {
      // Safari shows a video's first picture only when it's asked for a moment of it.
      const video = el('video', {
        src: `${url}#t=0.1`,
        preload: 'metadata',
        playsinline: true,
        'aria-label': f.name,
        onerror: () => instead('Can’t be played here'),
      });
      const play = el(
        'button',
        {
          type: 'button',
          class: 'note-play',
          'aria-label': `Play ${f.name}`,
          title: 'Play',
          onclick: () => {
            play.hidden = long.hidden = true;
            video.controls = true;
            video.currentTime = 0;
            video.play().catch(() => {});
          },
        },
        icon('play'),
      );
      const long = el('small', { class: 'note-long' }, n ? time(n) : '');
      node.append(video, play, long);
      return shape(node, w, h);
    }
    if (kind === 'audio') {
      const sound = el('audio', { src: url, preload: 'none', onerror: () => instead('Can’t be played here') });
      let all = n;
      const at = el('input', {
        type: 'range',
        min: '0',
        max: '1000',
        value: '0',
        'aria-label': `Where in ${f.name}`,
        oninput: () => {
          if (all) sound.currentTime = (at.value / 1000) * all;
        },
      });
      const long = el('small', {}, n ? time(n) : ''),
        play = iconButton('play', `Play ${f.name}`, () =>
          sound.paused ? sound.play().catch(() => {}) : sound.pause(),
        );
      const look = () => {
        fill(play, icon(sound.paused ? 'play' : 'stop'));
        play.setAttribute('aria-label', `${sound.paused ? 'Play' : 'Stop'} ${f.name}`);
        play.title = sound.paused ? 'Play' : 'Stop';
      };
      const moved = () => {
        const where = all ? Math.min(1, sound.currentTime / all) : 0;
        at.value = String(where * 1000);
        long.textContent = time(sound.paused && !sound.currentTime ? all : sound.currentTime);
      };
      for (const [on, act] of [
        ['play', look],
        ['pause', look],
        ['timeupdate', moved],
        [
          'ended',
          () => {
            sound.currentTime = 0;
          },
        ],
        [
          'durationchange',
          () => {
            if (Number.isFinite(sound.duration)) all = sound.duration;
          },
        ],
      ])
        sound.addEventListener(on, act);
      node.append(sound, play, el('span', { class: 'note-name' }, f.name), at, long);
      return node;
    }
    node.append(...line('note', f.name, el('small', {}, n ? size(n) : ''), save(f.name, url)));
    return node;
  }

  /** A note's picture over the whole window, with the others in that note a step away: the arrows, their keys, or a swipe. A press
   *  anywhere else, Escape, or a swipe down puts it away. */
  function large(node) {
    const there = [...(node.closest('.notes') || node.parentElement).querySelectorAll('.note-file.image:not(.coming)')],
      all = there.map((n) => ({ name: n.dataset.name, url: n.dataset.href.split('#')[0] }));
    let at = there.indexOf(node),
      from = null,
      swiped = false;
    const name = el('span', { class: 'note-large-name' }),
      count = el('span', { class: 'note-large-count', role: 'status' }),
      saves = el('span', { class: 'note-large-save' });
    const back = iconButton('back', 'Picture before', () => go(-1), { class: 'icon note-step' }),
      next = iconButton('into', 'Next picture', () => go(1), { class: 'icon note-step next' });
    const look = el('div', { class: 'note-large-look' });
    const box = el(
      'dialog',
      {
        class: 'note-large',
        tabindex: '-1',
        onclose: () => {
          visualViewport?.removeEventListener('resize', near);
          still();
          box.remove();
        },
        onclick: (e) => {
          if (!swiped && !e.target.closest('a, button')) box.close();
        },
      },
      el(
        'div',
        { class: 'note-large-bar' },
        name,
        count,
        saves,
        iconButton('close', 'Close', () => box.close()),
      ),
      look,
      all.length > 1 ? [back, next] : null,
    );
    function show() {
      const f = all[at],
        said = el('p', { hidden: true }, 'This picture can’t be shown.');
      box.setAttribute('aria-label', f.name);
      name.textContent = f.name;
      fill(saves, save(f.name, f.url));
      count.textContent = all.length > 1 ? `${at + 1} of ${all.length}` : '';
      fill(
        look,
        el('img', {
          src: f.url,
          alt: f.name,
          draggable: 'false',
          onerror: (e) => {
            e.target.hidden = true;
            said.hidden = false;
          },
        }),
        said,
      );
      for (const [b, more] of [
        [back, at > 0],
        [next, at < all.length - 1],
      ]) {
        if (!more && document.activeElement === b) box.focus();
        b.disabled = !more;
      }
      for (const n of [at + 1, at - 1]) if (all[n]) new Image().src = all[n].url; // so the next step has it at once
    }
    function go(by) {
      if (!all[at + by]) return;
      at += by;
      show();
    }
    const pull = (x, y) => {
      look.style.translate = x || y ? `${x}px ${y}px` : '';
    };
    /** Zoomed in with two fingers, one finger moves around in the picture. */
    const near = () => box.classList.toggle('near', (visualViewport?.scale || 1) > 1.01);
    box.addEventListener('pointerdown', (e) => {
      swiped = false;
      if (!e.isPrimary) {
        from = null;
        pull(0, 0);
        swiped = true;
      } else if (e.pointerType !== 'mouse' && !box.classList.contains('near') && !e.target.closest('a, button'))
        from = { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    const moved = (e) => {
      const x = e.clientX - from.x,
        y = e.clientY - from.y;
      return Math.abs(x) > Math.abs(y) ? [all[at - Math.sign(x)] ? x : x / 4, 0] : [0, Math.max(0, y)];
    };
    box.addEventListener('pointermove', (e) => {
      if (from?.id !== e.pointerId) return;
      const [x, y] = moved(e);
      if (Math.abs(x) + y > 8) swiped = true;
      if (swiped) pull(x, y);
    });
    box.addEventListener('pointerup', (e) => {
      if (from?.id !== e.pointerId) return;
      const [x, y] = moved(e);
      from = null;
      pull(0, 0);
      if (y > SWIPE * 1.5) box.close();
      else if (Math.abs(x) > SWIPE) go(-Math.sign(x));
    });
    box.addEventListener('pointercancel', () => {
      from = null;
      pull(0, 0);
    });
    box.addEventListener('keydown', (e) => {
      e.stopPropagation();
      const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (by && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        go(by);
      }
    });
    visualViewport?.addEventListener('resize', near);
    near();
    const still = letGrow();
    show();
    document.body.append(box);
    showWindow(box);
    box.focus();
  }

  return { draw, add: OPEN || globalThis.hetuFrameKey ? null : (file, on) => bringIn(file, on) }; // the notes on a computer of one's own (../../home) hold none

  /**
   * Starts a file on its way. Answers { node, size, got, stop() }: node shows how far it is until on.here({ name, href, shown })
   * is called, or on.here(null) when it was called off. on.told(): it moved. on.stuck(): it stopped, and says why; on.again(): it's going again.
   */
  function bringIn(file, on) {
    const node = el('span', { class: 'note-file file coming', contenteditable: 'false' }),
      said = el('small', { role: 'status' }, ''),
      far = el('i');
    const one = { node, size: file.size, got: 0, stop };
    let upload = null,
      xhr = null,
      off = false,
      what = {};
    const sort = /^(image|video|audio)\//.exec(file.type)?.[1],
      mark = sort === 'image' ? 'image' : sort === 'video' ? 'camera' : sort === 'audio' ? 'music' : 'note';
    const name = el('span', { class: 'note-name' }, file.name);
    const cancel = iconButton('close', `Don’t add ${file.name}`, () => {
      stop();
      on.here(null);
    });
    const row = el('span', { class: 'note-row' }),
      usual = [icon(mark), name, said, cancel, far];
    fill(row, ...usual);
    node.append(row);
    const moved = (n) => {
      one.got = n;
      far.style.setProperty('--far', `${(n / file.size) * 100}%`);
      const all = size(file.size),
        now = size(n);
      said.textContent = `${now.split(' ')[1] === all.split(' ')[1] ? now.split(' ')[0] : now} of ${all}`;
      on.told();
    };
    function stop() {
      if (off) return;
      off = true;
      xhr?.abort();
      what.close?.();
      if (upload) fetch(`/desk/api/files/uploads/${upload.id}`, { method: 'DELETE' }).catch(() => {});
    }
    const go = () => {
      node.classList.remove('stuck');
      fill(row, ...usual);
      said.textContent = 'Waiting';
      turn = turn.then(async () => {
        if (off) return;
        try {
          if (!what.file) {
            what = await look(file);
            if (off) return what.close?.();
            one.size = what.file.size;
            if (what.picture) {
              node.classList.add('image');
              node.classList.remove('file');
              shape(node, what.w, what.h);
              node.prepend(what.picture);
            }
          }
          const f = await send(what.file);
          if (off) return;
          off = true;
          what.close?.();
          const dims = what.w && what.h ? `${what.w}x${what.h}` : '',
            n = f.kind === 'file' ? f.size : Math.round(what.n || 0);
          const hint =
            f.kind === 'image'
              ? dims
              : f.kind === 'video'
                ? [dims, n || ''].filter(Boolean).join(',')
                : n
                  ? `${n}`
                  : '';
          on.here({ name: f.name, href: `${f.url}${hint ? `#${hint}` : ''}`, shown: f.kind === 'image' });
        } catch (e) {
          if (off) return;
          node.classList.add('stuck');
          fill(
            row,
            icon(mark),
            name,
            el('small', { class: 'bad', role: 'alert' }, e.message),
            e.again
              ? iconButton('replay', 'Try again', () => {
                  on.again();
                  go();
                })
              : null,
            cancel,
          );
          on.stuck();
        }
      });
    };
    go();
    return one;

    async function send(body) {
      if (!upload) {
        const r = await ask('', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: body.name, size: body.size }),
        });
        upload = r;
      }
      let got = upload.got,
        tries = 0;
      moved(got);
      for (;;) {
        const r = await part(body, got);
        if (off) return null;
        if (r.file) {
          moved(body.size);
          return r.file;
        }
        if (r.got > got) {
          got = r.got;
          tries = 0;
          moved(got);
          continue;
        }
        if (r.status === 404 || r.status === 400) {
          upload = null;
          throw problem(r.error || 'It couldn’t be added. Try again.', true);
        }
        if (++tries >= TRIES) throw problem(r.error || 'The connection keeps breaking off.', true);
        await wait(Math.min(15_000, 1000 * 2 ** tries));
        if (off) return null;
        // Where it got to: a part can be in though its answer was lost.
        const now = await ask(`/uploads/${upload.id}`).catch((e) => (e.gone ? Promise.reject(e) : null));
        if (now?.file) {
          moved(body.size);
          return now.file;
        }
        if (now) got = now.got;
        moved(got);
      }
    }
    /** One part, by the kind of request that tells how much has left. Never throws: a break answers { status: 0 }. */
    function part(body, at) {
      return new Promise((done) => {
        xhr = new XMLHttpRequest();
        let timer;
        const quiet = () => {
          clearTimeout(timer);
          timer = setTimeout(() => xhr.abort(), PATIENCE);
        };
        const end = () => {
          clearTimeout(timer);
          let r = {};
          try {
            r = JSON.parse(xhr.responseText);
          } catch {
            /* not ours */
          }
          done({
            status: xhr.status,
            ...r,
            ...(xhr.status === 409 && r.got > at ? {} : xhr.status >= 400 ? { got: undefined } : {}),
          });
        };
        xhr.upload.onprogress = (e) => {
          quiet();
          if (!off) moved(Math.min(body.size, at + e.loaded));
        };
        xhr.onloadend = end;
        xhr.open('PUT', `/desk/api/files/uploads/${upload.id}?at=${at}`);
        quiet();
        xhr.send(body.slice(at, at + upload.part));
      });
    }
  }
}

let turn = Promise.resolve(); // one file at a time, in the order they were added
const problem = (message, again = false, gone = false) => Object.assign(new Error(message), { again, gone });
async function ask(path, options) {
  let r;
  try {
    r = await fetch(`/desk/api/files${path}`, { ...options, signal: AbortSignal.timeout(PATIENCE * 2) });
  } catch {
    throw problem('You seem to be offline.', true);
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok)
    throw problem(j.error || 'It couldn’t be added just now.', ![400, 413].includes(r.status), r.status === 404);
  return j;
}

/** What can be known of a file before it's sent: its size on the page, how long it lasts, and for a picture a small copy to
 *  show meanwhile. An iPhone's HEIC picture becomes a JPEG if this browser can read it, since most others can't. */
async function look(file) {
  const named = /\.(hei[cf])$/i.test(file.name) || /^image\/hei[cf]/.test(file.type);
  if (/^image\//.test(file.type) || named) {
    const bits = await createImageBitmap(file).catch(() => null);
    if (!bits) return { file };
    const { width: w, height: h } = bits;
    try {
      const paint = (scale) => {
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(w * scale));
        c.height = Math.max(1, Math.round(h * scale));
        c.getContext('2d').drawImage(bits, 0, 0, c.width, c.height);
        return c;
      };
      const picture = paint(Math.min(1, 1000 / Math.max(w, h)));
      if (!named) return { file, w, h, picture };
      const jpeg = await new Promise((done) => paint(1).toBlob(done, 'image/jpeg', 0.9));
      return {
        file: jpeg ? new File([jpeg], file.name.replace(/\.hei[cf]$/i, '') + '.jpg', { type: 'image/jpeg' }) : file,
        w,
        h,
        picture,
      };
    } finally {
      bits.close();
    }
  }
  const kind = /^(video|audio)\//.exec(file.type)?.[1];
  if (!kind) return { file };
  const url = URL.createObjectURL(file),
    v = document.createElement(kind);
  v.preload = 'metadata';
  v.muted = true;
  const ok = await Promise.race([
    new Promise((done) => {
      v.onloadedmetadata = () => done(true);
      v.onerror = () => done(false);
      v.src = url;
    }),
    wait(5000),
  ]);
  const found = ok
    ? { w: v.videoWidth || 0, h: v.videoHeight || 0, n: Number.isFinite(v.duration) ? v.duration : 0 }
    : {};
  v.removeAttribute('src');
  v.load();
  URL.revokeObjectURL(url);
  return { file, ...found };
}
