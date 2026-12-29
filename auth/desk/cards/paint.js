import { icon } from '../shared/icons.js';
import { choicesIn, offNow } from '../shared/choices-in.js';
import { api } from '../shared/api.js';
import { sayOnce, setOnce } from '../shared/same.js';
import { PAINTS, address as styleAddress, partsOf, unplugged, unseen } from './style-rules.js';
import { MAX_JOIN } from '../cords/patch.js';
import { short } from '../agents/usage.js';
import { watch } from '../boards/written.js';
import { lackOf } from '../boards/due.js';
import { promptFields } from '../agents/fields.js';
import { calledIn } from './dress.js';
import { comparing } from './compare-item.js';
import { savePicture } from './picture-save.js';
import { eachAs } from '../cords/passed.js';
import { goingOf, passedThumbs, passedTile, sentLine, sumOfAll, some, went } from './passed-view.js';
import { atHome, lentNo, lentNotice, lentSays } from './lent.js';
import { startIn } from '../shared/typing.js';
import { askedOf } from '../agents/past-prompt.js';
// The Picture card (app 'paint'): it has a picture made from what's written on it and the text that comes in, by OpenAI, by Gemini or by a
// program on their own computer. It runs on the server like a Semantic card (src/agents/ai.js), which also keeps the pictures. This only draws it;
// ai.js, which it's a part of, knows how far each card is and lends it the rest.

/** Whether a name is in the words, as a word of its own. */
const namedIn = (words, name) =>
  !!name &&
  ` ${words.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `.includes(
    ` ${name
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()} `,
  );
const FRAMES = [
    ['', 'Square'],
    ['wide', 'Wide'],
    ['tall', 'Tall'],
  ],
  DETAIL = [
    ['', 'Usual'],
    ['fine', 'Fine'],
  ];
export const address = (id) => `/desk/api/ai/drawn/${id}`;
/** What one picture costs, about, in words for the button: '' when it's free or not known. into: how many pictures go in. */
export const about = (m, fine, into = 0) => {
  const n = m?.about?.[fine ? 1 : 0];
  return n ? `about $${(n + into * (m.start || 0)).toFixed(2)}` : '';
};
const options = (el, list) => list.map(([v, name]) => el('option', { value: v }, name));

/** h: the desk's helpers. x: what ai.js lends, { call, saveAsk(id, text), cards, pane, set, flush, addKey, boardId, start, refresh, show, add, tell, when, why, titled, answerEl, ended, painters(), runs(pane): the card as it runs, follows(pane): what of its board it follows, usual(pane): what its board has, forBoard(pane): choose that, joined(id): the pictures plugged in, in their order, [{ from, as, style, title, icon, drawn, refs: the ids of a Style card's }], arrange(id, those): set their order, names and what each is for, boxesOf(id): the Picture boxes plugged in, { title, some: how many, shape }, styleOf(id): the Style card it follows, pickStyle(id, button): choose one }. */
export function makePaint(h, x) {
  const { el, fill, iconButton, setIcon } = h,
    { call, cards, pane, set, flush } = x;
  const whoOf = (p) => x.painters()?.find((m) => m.id === (x.runs(p)?.who || 'gemini')) || null;
  const modelOf = (q) => {
    const p = x.runs(q),
      m = whoOf(q);
    // A card of the board that was just left is drawn once more, and has no settings here any more.
    return p && m && ((p.model ? m.models.find((y) => y.id === p.model) : atHome(m) ? null : m.models[0]) || null);
  };

  const SEVERAL =
    'To give Draw Things several pictures, update the Hetu app, set Draw Things’ API Server to gRPC and turn on Enable Model Browser.';
  /** Who makes it and how: a button that says it, and the choices behind it (more). */
  const picked = (p) => (x.follows(p) ? 'board' : p.who || 'gemini');
  function choices(p, read) {
    const now = () => pane(p.id) || p,
      put = (change) => {
        set(p.id, change);
        x.show();
        flush();
      };
    const who = el('select', {
      'aria-label': 'Who makes it',
      onchange: () => {
        if (who.value === 'board') return put({ who: undefined, model: undefined, hurry: undefined });
        const m = x.painters()?.find((y) => y.id === who.value);
        if (!m?.ready && m?.id !== 'client') {
          who.value = picked(now());
          if (m)
            x.addKey(m.service, p.id, () => {
              const y = x.painters()?.find((z) => z.id === m.id);
              if (y?.ready && pane(p.id)) choose(y);
            });
          return;
        }
        choose(m);
      },
    });
    const choose = (m) =>
      put({
        who: m.id === 'gemini' && !x.usual(now()) ? undefined : m.id,
        model: atHome(m) ? (m.models.find((y) => y.on) || m.models[0])?.id : undefined,
        hurry: undefined,
      });
    const model = el('select', {
      'aria-label': 'Model',
      onchange: () =>
        put({
          who: whoOf(now())?.id === 'gemini' && !x.usual(now()) ? undefined : whoOf(now())?.id,
          model: !atHome(whoOf(now())) && model.selectedIndex === 0 ? undefined : model.value,
        }),
    });
    const frame = el(
      'select',
      { 'aria-label': 'Shape', onchange: () => put({ frame: frame.value || undefined }) },
      options(el, FRAMES),
    );
    const fine = el(
      'select',
      { 'aria-label': 'Detail', onchange: () => put({ fine: fine.value ? true : undefined }) },
      options(el, DETAIL),
    );
    const off = el(
      'select',
      { 'aria-label': 'If that computer is off', onchange: () => put({ hurry: off.value ? true : undefined }) },
      options(el, [
        ['', 'Wait for it'],
        ['stop', 'Say so, and stop'],
      ]),
    );
    const row = (name, field) => el('label', {}, el('span', {}, name), field),
      fineRow = row('Detail', fine),
      offRow = row('If it’s off', off),
      modelRow = row('Model', model),
      all = x.forBoard
        ? el(
            'button',
            { type: 'button', class: 'ai-all', onclick: () => x.forBoard(now()) },
            'Set for the whole board…',
          )
        : null,
      state = el('small', { role: 'status' }),
      where = el('small', { class: 'paint-where' });
    const more = el(
        'div',
        { class: 'card-more ai-who', hidden: true },
        row('Who makes it', who),
        modelRow,
        offRow,
        all,
        row('Shape', frame),
        fineRow,
        state,
        where,
      ),
      name = el('span');
    const open = el(
      'button',
      {
        type: 'button',
        class: 'ai-mind',
        'aria-expanded': 'false',
        onclick: () => {
          more.hidden = !more.hidden;
          open.setAttribute('aria-expanded', String(!more.hidden));
          if (more.hidden) return;
          x.refresh();
          more.parentElement.scrollTop = more.parentElement.scrollHeight;
        },
      },
      icon('tune'),
      name,
    );
    function refresh() {
      const y = x.runs(now()),
        m = whoOf(y),
        its = modelOf(y),
        usual = x.usual(now()),
        same = !!x.follows(now()),
        mine = m?.id === 'client',
        lent = y.who === 'lent';
      const boxes = x.boxesOf?.(p.id);
      const shape = boxes?.some ? (boxes.shape === 'square' ? '' : boxes.shape) : y.frame || '';
      const called = [
        mine
          ? its?.name || 'Choose a model'
          : its?.name || (lent ? 'Lent to you before' : y.model) || m?.name || 'Gemini',
        FRAMES.find(([v]) => v === shape)[1],
        !mine && !lent && y.fine ? 'Fine' : '',
      ]
        .filter(Boolean)
        .join(' · ');
      sayOnce(name, called);
      setOnce(open, 'title', `Who makes it: ${called}${same ? ' (as on the whole board)' : ''}`);
      if (open.dataset.same !== String(same)) {
        open.dataset.same = String(same);
        open.firstElementChild.replaceWith(icon(same ? 'board' : 'tune'));
      }
      choicesIn(
        el,
        who,
        [
          usual && ['board', 'Board’s choice'],
          ...(x.painters() || []).map((z) => [
            z.id,
            z.ready
              ? z.name
              : z.id === 'client'
                ? `${z.name} (${z.models.length ? 'not connected' : 'no picture maker yet'})`
                : `${z.name} (add a key)`,
          ]),
          lent && !m && ['lent', 'Not lent to you any more'],
        ],
        picked(now()),
      );
      choicesIn(
        el,
        model,
        [
          !its && m && [y.model || '', 'Choose one'],
          ...(m?.models || []).map((z) => [z.id, z.on === false ? `${z.name} (not connected)` : z.name]),
        ],
        its?.id || y.model || '',
      );
      const show = (field, value) => {
        if (field.value !== value) field.value = value;
      };
      show(frame, shape);
      frame.disabled = !!boxes?.some;
      frame.title = boxes?.some ? `The shape its boxes were drawn in, on ${boxes.title}` : '';
      show(fine, y.fine ? 'fine' : '');
      show(off, y.hurry ? 'stop' : '');
      fineRow.hidden = mine || lent;
      if (all) all.hidden = lent;
      offRow.hidden = !mine || same;
      modelRow.hidden = same || (lent && !(m?.models.length > 1));
      const says = offNow(its, !y.hurry);
      if (state.textContent !== says) state.textContent = says;
      const goes = !m
        ? ''
        : !mine
          ? `What you write and plug in goes to ${m.company}.`
          : !m.models.length
            ? 'The Hetu client can share Draw Things, a free app for the Mac, once that’s running with its API server on.'
            : 'What you write and plug in goes to the app on your computer, which chooses the model and may take minutes. Each run replaces what’s typed there. If Cloud Compute or another server is on in that app, it goes there, and may cost credits.' +
              ((its?.joins || 1) > 1 ? '' : ` ${SEVERAL}`);
      if (lent) lentSays(el, where, its, () => read());
      else sayOnce(where, goes);
    }
    const use = (id) => choose(x.painters().find((m) => m.id === id));
    return { open, more, refresh, use };
  }

  function view(p) {
    const ask = el('textarea', {
      class: 'ai-ask',
      rows: '3',
      maxlength: '4000',
      'aria-label': 'What to show',
      placeholder: 'What should it show? The text you plug in comes first, then this.',
    });
    const tab = el(
      'button',
      { type: 'button', class: 'card-tab', onclick: () => turn(page.hidden) },
      el('span', {}, 'Prompt'),
    );
    const turn = (open) => {
      v.open = open;
      set(p.id, { folded: open ? undefined : true });
      v.refresh();
      if (open) startIn(ask);
    };
    const wide = () => v.wide ?? v.root.clientWidth; // known already when all cards are brought up to date (show in ai.js)
    const narrow = () => pane(p.id)?.arrange?.ask !== 'top' && (wide() || pane(p.id)?.w || 0) < 460; // as in card.css
    // A press costs money, so it says so in words, and how much.
    const go = el('button', { type: 'button', class: 'card-go paint-go' }),
      said = el('span', { class: 'card-said', role: 'status' }),
      mind = choices(p, () => notice.open());
    const past = iconButton('history', 'Content version history', () => (v.past ? closePast() : openPast()));
    const pin = iconButton('pin', 'Pin', () => {
      set(p.id, { pinned: pane(p.id)?.pinned ? undefined : true });
      v.refresh();
      flush();
    });
    const down = iconButton('download', 'Download the picture', download);
    const lacks = el('span'),
      need = el(
        'p',
        { class: 'ai-need', hidden: true },
        lacks,
        el('button', { type: 'button', onclick: () => x.addKey(whoOf(pane(p.id))?.service, p.id) }, 'Add a key'),
      ),
      barred = el('p', { class: 'ai-need', hidden: true }),
      borrow = el('button', { type: 'button', hidden: true, onclick: () => mind.use('lent') });
    need.append(' ', borrow);
    const out = el('div', { class: 'card-look full paint-look' }),
      list = el('div', { class: 'card-look text', hidden: true });
    const thumbs = el('div', { class: 'card-thumbs', hidden: true }),
      cant = el('p', { class: 'ai-need', role: 'status', hidden: true });
    // A maker that doesn't get a style's pictures: said above the pages, so also while the prompt is closed.
    const blind = el('span'),
      toWords = el(
        'button',
        {
          type: 'button',
          title: 'Adds a Semantic card that puts the pictures in words. It asks an AI only when you press Run',
          onclick: () => {
            x.styleWords?.(p.id);
            v.refresh();
          },
        },
        'Get words from them',
      );
    const other = el(
        'button',
        {
          type: 'button',
          onclick: () => {
            turn(true);
            if (mind.more.hidden) mind.open.click();
            mind.more.querySelector('select').focus({ preventScroll: true });
          },
        },
        'Choose another maker',
      ),
      unlooked = el('p', { class: 'ai-need', role: 'status', hidden: true }, blind, ' ', toWords, ' ', other),
      missing = el('p', { class: 'ai-need', role: 'status', hidden: true });
    const lookName = el('span'),
      look = el(
        'button',
        {
          type: 'button',
          class: 'ai-mind',
          'aria-haspopup': 'menu',
          hidden: !x.pickStyle,
          onclick: () => x.pickStyle(p.id, look),
        },
        icon('palette'),
        lookName,
      );
    const fields = promptFields(h, { id: p.id, ask, pane, set, plugged: x.plugged, setup: () => x.setup(p.id) });
    const boxed = el('span', { class: 'paint-boxes', hidden: true }, icon('places'), el('span'));
    const page = el(
        'div',
        { class: 'card-page' },
        thumbs,
        fields.box.root,
        fields.line,
        boxed,
        el('div', { class: 'paint-set' }, mind.open, look),
        mind.more,
      ),
      bar = el('div', { class: 'card-bar' }, go, past, pin, down, said);
    const v = {
      id: p.id,
      open: null,
      past: false,
      trouble: '',
      saving: 0,
      save,
      shown: null,
      root: el(
        'div',
        { class: 'card-root' },
        need,
        barred,
        cant,
        missing,
        unlooked,
        fields.row,
        el('div', { class: 'card-pages' }, tab, page, out, list),
        bar,
      ),
    };

    const notice = lentNotice(h, {
      card: v.root,
      agreed: async () => {
        await x.refresh();
        v.refresh();
      },
      refuse: () => {
        set(p.id, { who: undefined, model: undefined });
        v.refresh();
        flush();
      },
    });
    async function save() {
      clearTimeout(v.saving);
      v.saving = 0;
      fields.sockets(false);
      const text = ask.value,
        r = await (v.sent = x.saveAsk(p.id, text));
      if (!r.ok) v.trouble = `Not saved: ${r.error || 'try again'}`;
      return r.ok;
    }
    const words = watch(ask, (was, now) =>
      x.wrote(p.id, 'ask', { ask: was }, { ask: now }, 'wrote in', {
        typing: true,
        about: { blanks: pane(p.id)?.blanks || [] },
      }),
    );
    v.put = words.set;
    ask.addEventListener('input', () => {
      v.trouble = '';
      clearTimeout(v.saving);
      v.saving = setTimeout(async () => {
        await save();
        v.refresh();
      }, 700);
      const title = x.titled(ask.value);
      if (title !== (pane(p.id)?.title || '')) set(p.id, { title: title || undefined });
    });
    ask.addEventListener('blur', () => {
      fields.sockets(true);
      v.refresh();
    });
    ask.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        go.click();
      }
    });
    // ---------- the pictures it starts from, and those of its style ----------
    let laid = '',
      refs = { id: '', at: 0, all: [], words: null },
      sent = 0;
    /** The pictures of the Style card it follows. They're that card's, so they're looked up again now and then. */
    async function lookUp(id) {
      if (!id) {
        refs = { id: '', at: 0, all: [], words: null };
        return;
      }
      if (refs.id === id && Date.now() - refs.at < 15_000) return;
      refs = { id, at: Date.now(), all: refs.id === id ? refs.all : [], words: refs.id === id ? refs.words : null };
      const r = await api(`/desk/api/styles/cards/${id}`)
        .then((y) => (y.ok ? y.json() : y.status === 404 ? {} : null))
        .catch(() => null); // 404: one just put on the board, still empty
      if (r && refs.id === id) {
        refs.all = (r.refs || []).map((y) => y.id);
        refs.words = !!(r.look?.trim() || r.always?.trim());
        v.refresh();
      }
    }
    const nameOf = (y) => y.as || y.title;
    /** Put its name where they're writing. */
    function insert(name) {
      const at = document.activeElement === ask || ask.selectionStart ? ask.selectionStart : ask.value.length,
        before = ask.value.slice(0, at),
        after = ask.value.slice(at),
        word = `${before && !/\s$/.test(before) ? ' ' : ''}${name}${/^[\s.,;:]/.test(after) ? '' : ' '}`;
      if (ask.value.length + word.length > ask.maxLength) return;
      ask.value = before + word + after;
      ask.focus({ preventScroll: true });
      ask.setSelectionRange(at + word.length, at + word.length);
      ask.dispatchEvent(new Event('input', { bubbles: true }));
    }
    function arrange(list) {
      x.arrange(p.id, list);
      laid = '';
      v.refresh();
      flush();
    }
    function drawJoined(all, style, most) {
      lookUp(style?.id);
      if (style?.refs) refs.all = style.refs; // its card on this board knows them first
      const parts = all.filter((y) => !y.style),
        goings = goingOf(all, most),
        going = (y) => goings[all.indexOf(y)],
        several = sumOfAll(parts.map(going)) > 1,
        looks = all.map((y) => (y.drawn && cards.get(y.from)?.answer) || '');
      // How many of the style's pictures go along: as many as fit after the others. One that takes a single picture gets the style's words.
      const room = Math.min(
          PAINTS,
          most > 1 ? (atHome(whoOf(pane(p.id))) ? most - Math.max(1, sumOfAll(goings)) : PAINTS) : 0,
        ),
        goes = (sent = Math.max(0, Math.min(room, refs.all.length)));
      const key = JSON.stringify([
        all,
        looks,
        goings,
        all.map((y, n) =>
          Array.from({ length: goings[n] }, (_, i) => namedIn(ask.value, eachAs(nameOf(y), i, goings[n]))),
        ),
        style,
        refs.all,
        refs.words,
        goes,
      ]);
      thumbs.hidden = !all.length && !refs.all.length;
      const hint = x.boxesOf?.(p.id)?.some
        ? 'Describe the whole scene: the place, the light, the mood. The boxes say what goes where.'
        : several
          ? `What to take from each? Such as: the face from ${eachAs(nameOf(parts[0]), 0, going(parts[0]))}, the clothes from ${eachAs(nameOf(parts.at(-1)), going(parts.at(-1)) - 1, going(parts.at(-1)))}.`
          : 'What should it show? The text you plug in comes first, then this.';
      setOnce(ask, 'placeholder', hint);
      if (key === laid || (thumbs.contains(document.activeElement) && document.activeElement.matches('input'))) return; // not under their hands
      laid = key;
      const swap = (i, j) => {
        const next = [...all],
          a = all.indexOf(parts[i]),
          b = all.indexOf(parts[j]);
        [next[a], next[b]] = [next[b], next[a]];
        arrange(next);
      };
      const tile = (y, i) => {
        const name = nameOf(y),
          used = !y.style && (!several || namedIn(ask.value, name)),
          kept = looks[all.indexOf(y)],
          at = sumOfAll(parts.slice(0, Math.max(0, i)).map(going)); // the pictures before it
        const field = el('input', {
          value: y.as,
          placeholder: y.title,
          maxlength: '40',
          'aria-label': going(y) > 1 ? `What these ${going(y)} pictures are` : `What picture ${at + 1} is`,
          title: name,
          onkeydown: (e) => {
            e.stopPropagation();
            if (e.key === 'Enter' && !e.isComposing) field.blur();
          },
          onblur: () => {
            const as = field.value.replace(/\s+/g, ' ').trim();
            if (as !== y.as) arrange(all.map((z) => (z === y ? { ...z, as } : z)));
            else setTimeout(v.refresh);
          },
        });
        const only = iconButton(
          'palette',
          y.style ? `Use what’s in ${name} again, not only its style` : `Take only the style of ${name}`,
          () => arrange(all.map((z) => (z === y ? { ...z, style: !y.style } : z))),
        );
        only.classList.add('paint-only');
        only.classList.toggle('held', y.style);
        only.setAttribute('aria-pressed', String(y.style));
        const before =
            i > 0 && !y.style
              ? iconButton('back', `Use ${name} before ${nameOf(parts[i - 1])}`, () => swap(i, i - 1))
              : null,
          under = y.style ? el('small', { title: name }, 'Style only') : several ? field : null;
        if (y.refs?.length)
          return passedTile(el, {
            ids: y.refs,
            goes: going(y),
            at,
            name,
            numbered: several && !y.style,
            used: (as) => namedIn(ask.value, as),
            insert,
            tools: [before, only],
            under,
          });
        return el(
          'div',
          { class: 'paint-from' },
          el(
            'div',
            { class: 'card-thumb' },
            el(
              'button',
              {
                type: 'button',
                class: used ? 'used' : '',
                'aria-label': y.style
                  ? `${name}, for its style only`
                  : `Picture ${at + 1}, ${name}${several ? ': put its name in the prompt' : ''}`,
                title: y.style || !several ? name : used ? `${name} is in the prompt` : `Put “${name}” in the prompt`,
                onmousedown: (e) => e.preventDefault(),
                onclick: () => {
                  if (several && !y.style) insert(name);
                },
              },
              kept
                ? el('img', {
                    src: address(kept),
                    alt: '',
                    draggable: 'false',
                    onerror: (e) => e.target.replaceWith(icon(y.icon)),
                  })
                : icon(y.icon),
              several && !y.style ? el('span', {}, String(at + 1)) : null,
            ),
            before,
            only,
          ),
          under,
        );
      };
      const own = refs.all.slice(0, PAINTS),
        more = refs.all.length - own.length;
      fill(
        thumbs,
        parts.map(tile),
        all.filter((y) => y.style).map((y) => tile(y, -1)),
        own.length
          ? el(
              'div',
              {
                class: 'paint-from paint-style',
                title: `The style of ${style.title}${goes ? '' : '. This maker gets its words only'}`,
              },
              el(
                'div',
                { class: 'card-thumbs' },
                own.map((id, i) =>
                  el(
                    'div',
                    { class: `card-thumb${i < goes ? '' : ' unsent'}` },
                    el('img', { src: styleAddress(id), alt: '', draggable: 'false' }),
                  ),
                ),
              ),
              el(
                'small',
                {},
                `Style${!goes ? (refs.words === false ? ', not seen' : ', words only') : goes < own.length ? `, first ${goes}` : more ? `, first ${own.length} of ${refs.all.length}` : ''}`,
              ),
            )
          : null,
      );
    }
    async function begin(again) {
      closePast();
      v.trouble = '';
      v.starting = x.sending(p.id, true);
      v.refresh();
      if (await save()) v.trouble = await x.start(p.id, undefined, again);
      v.starting = x.sending(p.id, false, !v.trouble);
      v.refresh();
    }
    go.addEventListener('click', async () => {
      const busy = cards.get(p.id)?.state;
      if (busy && busy !== 'idle') {
        const r = await call('/stop', 'POST', { board: x.boardId(), card: p.id });
        v.trouble = v.unstopped = r.ok ? '' : r.error || 'It didn’t stop. Try again.';
        await x.refresh();
        return v.refresh();
      }
      if (v.starting) return;
      if (narrow() && v.open) turn(false); // on to the picture
      begin();
    });
    async function download() {
      if (await savePicture(el, address(cards.get(p.id)?.answer), calledIn(pane(p.id)))) return;
      v.trouble = 'The download didn’t work. Try again.';
      v.refresh();
    }
    const picture = (id, alt) =>
      el('img', {
        src: address(id),
        alt,
        loading: 'lazy',
        draggable: 'false',
        onerror: (e) => e.target.replaceWith(el('p', {}, 'This picture isn’t kept any more.')),
      });
    async function openPast() {
      if (narrow() && v.open) turn(false);
      v.past = true;
      fill(list, el('p', { class: 'card-empty' }, 'Loading…'));
      v.refresh();
      const r = await call(`/cards/${p.id}/history`);
      if (!v.past) return;
      fill(
        list,
        r.runs?.length > 1 && comparing.button(p.id),
        !r.ok
          ? el('p', { class: 'card-empty' }, r.error || 'The content version history can’t be read just now.')
          : !r.runs.length
            ? el('p', { class: 'card-empty' }, 'It hasn’t made any yet.')
            : r.runs.map((y) =>
                el(
                  'div',
                  { class: 'ai-run paint-run' },
                  y.answer ? picture(y.answer, 'A picture it made before') : null,
                  y.went ? el('small', {}, sentLine(y.went)) : null,
                  el(
                    'details',
                    {},
                    el(
                      'summary',
                      {},
                      x.when(y.at),
                      el(
                        'span',
                        {},
                        `${y.problem ? ` · ${y.problem}` : y.ended ? '' : ' · running'}${y.by ? ` · ${y.by}` : ''}${y.tokens ? ` · ${short(y.tokens)} tokens` : ''}`,
                      ),
                    ),
                    y.cameIn
                      .map((c) => [
                        el('h4', {}, `Came in from ${c.title}${c.into ? ` for “${c.into}”` : ''}`),
                        c.refs
                          ? passedThumbs({ el, icon }, c.refs)
                          : c.kept
                            ? picture(c.kept, `The picture from ${c.title}`)
                            : c.picture
                              ? el('p', {}, 'A picture. It isn’t kept.')
                              : x.answerEl(c.text),
                      ])
                      .flat(),
                    askedOf(el, y.ask, ask, () => (closePast(), turn(true))),
                    y.went ? went({ el, icon }, y.went, y.by) : null,
                  ),
                  y.answer && y.answer !== cards.get(p.id)?.answer
                    ? el(
                        'div',
                        { class: 'ai-bar' },
                        el(
                          'button',
                          {
                            type: 'button',
                            title: 'Makes this the card’s picture again',
                            onclick: () => putBack(y.id),
                          },
                          'Use this picture',
                        ),
                      )
                    : null,
                ),
              ),
      );
    }
    async function putBack(run) {
      const r = await call(`/cards/${p.id}/answer`, 'PUT', { run });
      closePast();
      v.trouble = r.ok ? '' : r.error;
      await x.refresh();
    }
    function closePast() {
      if (v.past) {
        v.past = false;
        v.refresh();
      }
    }

    v.fit = fields.box.fit;
    v.refresh = () => {
      const c = cards.get(p.id),
        now = pane(p.id),
        state = v.starting ? 'waiting' : c?.state || 'idle',
        who = whoOf(now),
        its = modelOf(now);
      x.ended(v, c);
      if (c && !v.saving && ask.value !== c.ask && document.activeElement !== ask) words.set(c.ask);
      const quiet = !!v.trouble || (state === 'idle' && !!c?.problem);
      fields.refresh({ known: !!c, quiet, later: v.wide !== undefined });
      // A picture that came along a cord turns a narrow card to it, unless they're writing.
      if (v.shown !== null && c?.answer && c.answer !== v.shown && v.open && narrow() && document.activeElement !== ask)
        v.open = false;
      const open = v.open ?? (!now?.folded && !(narrow() && c?.answer));
      if (c && wide()) v.open = open;
      page.hidden = !open;
      tab.setAttribute('aria-expanded', String(open));
      tab.title = open ? 'Close the prompt' : `Prompt: ${ask.value || 'nothing yet'}`;
      mind.refresh();
      const from = x.joined(p.id),
        most = its?.joins || 1,
        over = from.length > 1 && !!its && from.length > most;
      const style = x.styleOf(p.id);
      drawJoined(from, style, its?.joins || (atHome(who) ? 1 : MAX_JOIN));
      sayOnce(lookName, style ? style.title : 'Style');
      look.title = style ? `Follows the style ${style.title}` : 'Follow a style: one look for all your pictures';
      const boxes = x.boxesOf?.(p.id);
      boxed.hidden = !boxes?.some;
      if (boxes?.some) {
        sayOnce(
          boxed.lastElementChild,
          `${some(boxes.some, 'box').replace(/xs$/, 'xes')}${its?.boxes ? '' : ', in words'}`,
        );
        boxed.title = its?.boxes
          ? `Where things go, from ${boxes.title}`
          : `Where things go, from ${boxes.title}. This maker takes no boxes, so it’s told in words, which it follows less closely`;
      }
      // Said before a press, since a maker that leaves pictures out wouldn't say so.
      cant.hidden = !over;
      if (over)
        cant.textContent =
          most > 1
            ? `${its.name} joins ${most} pictures at most, and ${from.length} are plugged in.`
            : `${its.name} can start from one picture only, and ${from.length} are plugged in. Choose another maker, or unplug some.${who?.id === 'client' ? ` ${SEVERAL}` : ''}`;
      const gone = unplugged(ask.value, from.length);
      missing.hidden = !gone || state !== 'idle';
      if (missing.textContent !== gone) missing.textContent = gone;
      // The Style card on this board knows its words before they're saved. told is null until they're known.
      const typed = style?.text === undefined ? null : partsOf(style.text),
        told = typed ? !!(typed.look || typed.always) : refs.words;
      const miss =
        style && who && !over && told !== null && refs.words !== null
          ? unseen({
              name: style.title,
              words: told,
              pictures: refs.all.length,
              goes: sent,
              own: atHome(who),
              joins: most,
            })
          : '';
      // The rest of what this maker doesn't get, as the server knows it (src/agents/ai-takes.js).
      const less = (c?.leaves || []).filter((l) => l.what === 'never' || (l.what === 'style' && !miss)),
        left = [miss, ...less.map((l) => l.say)].filter(Boolean).join(' ');
      unlooked.hidden = !left || over;
      other.hidden = !atHome(who);
      toWords.hidden = !miss || !x.styleWords || !refs.all.length;
      if (blind.textContent !== left) blind.textContent = left;
      need.hidden = !who || who.ready || who.id === 'client';
      if (!need.hidden) sayOnce(lacks, `This card needs your ${who.company} API key. `);
      const lender = x.painters()?.find((m) => m.id === 'lent');
      borrow.hidden = !lender;
      if (lender) sayOnce(borrow, `Use ${lender.name}`);
      notice.refresh(who?.id === 'lent' ? its : null);
      const none = now && x.painters() && x.runs(now).who === 'lent' ? lentNo(its) : '',
        no = none || c?.keyNo || lackOf(c, 'image')?.long;
      if (no && need.hidden) sayOnce(barred, no);
      barred.hidden = !no || !need.hidden;
      barred.classList.toggle('waits', !none && !c?.keyNo && !!no);
      const pinned = !!now?.pinned && !!c?.answer,
        into = sumOfAll(goingOf(from, its ? most : MAX_JOIN)) + Math.min(PAINTS, refs.all.length),
        cost = about(its, now?.fine, into);
      const word = state !== 'idle' ? 'Stop' : pinned ? 'Pass it on' : cost ? `Make · ${cost}` : 'Make';
      if (go.textContent !== word)
        fill(go, word.startsWith('Make · about ') ? ['Make · ', el('span', {}, 'about '), word.slice(13)] : word);
      go.disabled = (over || !!none) && state === 'idle' && !pinned;
      go.title =
        state !== 'idle'
          ? ''
          : pinned
            ? 'Pass the pinned picture on, without making another'
            : who && !atHome(who)
              ? `One picture from ${who.name}, ${cost}${into ? `, with the ${into === 1 ? 'picture that goes' : `${into} pictures that go`} in` : ''}, paid with your ${who.company} key`
              : '';
      list.hidden = !v.past;
      out.hidden = v.past;
      pin.hidden = down.hidden = !c?.answer || state !== 'idle' || v.past;
      past.hidden = state !== 'idle' && !v.past;
      fields.arranged(v.root, { past: [past, v.past], pin: [pin, pinned], down: [down] });
      setIcon(
        pin,
        'pin',
        'Pin',
        pinned ? 'Unpin: make a new one each time' : 'Pin this picture: chains pass it on without making another',
      );
      pin.classList.toggle('held', pinned);
      pin.setAttribute('aria-pressed', String(pinned));
      setIcon(past, v.past ? 'back' : 'history', v.past ? 'Back to the picture' : 'Content version history');
      const ahead = state === 'running' ? x.placeOf(p.id) : '';
      x.tell(
        v.root,
        v.trouble ||
          (ahead
            ? `${ahead}…`
            : state === 'running'
              ? c.wants
                ? 'Waiting for a picture…'
                : who?.id === 'client'
                  ? 'Making it, which can take minutes…'
                  : 'Making it…'
              : state === 'waiting'
                ? (v.starting && 'Sending…') || lackOf(c)?.short || 'Waiting its turn…'
                : pinned
                  ? `Pinned, from ${x.when(c.answeredAt)}`
                  : c?.problem ||
                    (c?.answeredAt && c.answer
                      ? notice.left(its) || `${x.when(c.answeredAt)}${c.by && !narrow() ? ` · ${c.by}` : ''}`
                      : notice.left(its))),
        !!(v.trouble || (state === 'idle' && !pinned && c?.problem)),
      );
      v.root.closest('.pane')?.classList.toggle('working', state === 'running' && !ahead);
      out.classList.toggle('stale', state === 'running' && !pinned); // the last picture, while the next is being made
      const id = c?.answer || '';
      if (id === v.shown) return;
      v.shown = id;
      if (!id) {
        fill(out, el('p', { class: 'card-empty' }, 'The picture shows here.'));
        return;
      }
      // The one before stays until the new one can be seen, which then fades in over it.
      const old = [...out.children],
        img = el('img', { alt: now?.title || 'The picture it made', draggable: 'false' });
      const clear = () => {
        for (const o of old) o.remove();
      };
      for (const o of old) o.classList.add('ai-old'); // it stays dimmed under the new one
      img.onload = () => {
        if (old.some((o) => o.tagName !== 'IMG')) clear();
        else setTimeout(clear, 250);
      };
      img.onerror = () => {
        clear();
        img.replaceWith(el('p', { class: 'card-empty' }, 'The picture can’t be shown just now.'));
      };
      img.src = address(id);
      out.append(img);
    };
    return x.add(v);
  }
  return { view };
}
