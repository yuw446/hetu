// "Who runs its AI": a popup that chooses who answers, and who makes the pictures, for a whole board at once, or for all boards (board-ai.js
// has the rules, src/agents/ai-boards.js saves it). It says what changes on each card and what that costs, and nothing changes before the button is pressed.
import { api } from '../shared/api.js';
import { asRun, hasOwn, aiKind } from '../agents/board-ai.js';
import { MODEL } from '../boards/layout.js';
import { about } from './paint.js';
import { fadeAway } from '../shared/fading.js';
import { showWindow } from '../shared/typing.js';

const ask = async (path, method = 'GET', body) => {
  try {
    const r = await api(path, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    return { ok: r.ok, ...(await r.json().catch(() => ({}))) };
  } catch {
    return { ok: false, error: 'You seem to be offline.' };
  }
};
const USUAL = { words: 'claude', pictures: 'gemini' },
  NAME = { words: 'Words', pictures: 'Pictures' };
const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** board: it as it's saved, { id, name, version, layout, ai }. kind: which of the two to begin with. from: the card it was asked from, as it runs, whose
 *  AI is offered. titleOf(pane). saved(board): it's done. boards: all of them, to choose for everywhere: then the rows are boards, and saved gets them all. */
export async function openCompute({
  el,
  fill,
  iconButton,
  icon,
  board,
  boards = null,
  kind,
  from,
  titleOf,
  restore,
  addKey,
  saved,
}) {
  const kindsIn = (b, k) => b.layout.panes.filter((p) => aiKind(p) === k),
    kinds = ['words', 'pictures'];
  /** What can be ticked: the board's cards, or every board that has some. Each { id, title, cards, ai: its board's choice, own: whether it has a choice of its own }. */
  const rowsOf = (k) =>
    boards
      ? boards
          .map((b) => ({ id: b.id, title: b.name, cards: kindsIn(b, k), ai: b.ai, own: !b.ai?.[k]?.all }))
          .filter((x) => x.cards.length)
      : kindsIn(board, k).map((p) => ({ id: p.id, title: titleOf(p), cards: [p], ai: board.ai, own: hasOwn(p) }));
  const cardsOf = (k) => rowsOf(k).flatMap((x) => x.cards),
    one = boards ? 'board' : 'card';
  if (!kind) kind = cardsOf('pictures').length > cardsOf('words').length ? 'pictures' : 'words';
  let state = null,
    busy = false;
  const chosen = {},
    lists = new Map(); // for each kind { who, model, hurry, cards: Set }; and an AI's id → its models
  // One that's lent to you is chosen on the card itself, by the person whose card it is.
  const makers = (k = kind) => (k === 'pictures' ? state.painters?.filter((m) => m.id !== 'lent') : state.minds) || [],
    makerOf = (id, k = kind) => makers(k).find((m) => m.id === id);
  const named = (m) => (kind === 'pictures' ? m?.models : m?.named);
  const everywhere = () => state.everywhere?.[kind];
  /** The choice as it runs: "all of Hetu" is what's chosen there. */
  const meant = (c) => (c.who === 'all' ? { ...everywhere(), cards: c.cards } : c);
  const madeBy = (p, ai) => {
    const x = asRun(p, ai);
    return { who: x.who || USUAL[kind], model: x.model || '', fine: p.fine, hurry: !!x.hurry };
  };
  const modelIn = (x) => {
    const all = named(makerOf(x.who));
    return (
      all?.find((m) => m.id === x.model) ||
      (kind === 'pictures' && !x.model && x.who !== 'client' ? all?.[0] : null) ||
      null
    );
  };
  const called = (x) => {
    const m = makerOf(x.who);
    if (x.who === 'client' && !x.model) return 'No model chosen yet';
    return (
      modelIn(x)?.name ||
      (x.who === 'client' ? 'A model that’s gone' : [m?.name || 'One that’s gone', x.model].filter(Boolean).join(' · '))
    );
  };
  const wereOf = (x) => x.cards.map((p) => madeBy(p, x.ai)),
    wasOf = (x) => {
      const [first, ...more] = new Set(wereOf(x).map(called));
      return more.length ? `${first} and ${more.length} more` : first;
    };

  /** Fill a list. With the same choices as before, only their words change, so one that's open stays open. */
  function offer(select, ...all) {
    const next = all.flat().filter(Boolean),
      now = [...select.options];
    if (now.length !== next.length || now.some((o, i) => o.value !== next[i].value)) return fill(select, next);
    for (const [i, o] of now.entries()) {
      if (o.textContent !== next[i].textContent) o.textContent = next[i].textContent;
      o.disabled = next[i].disabled;
    }
  }

  const seg = el('div', { class: 'compute-kinds', role: 'group', 'aria-label': 'What for' });
  const who = el('select', {
    'aria-label': 'Who',
    onchange: () => {
      const c = chosen[kind],
        m = makerOf(who.value);
      if (m && !m.ready && m.id !== 'client') {
        const { id, service } = m;
        dialog.close();
        return addKey(service, { asked: { title: boards ? 'all of Hetu' : `“${board.name}”`, why: id } });
      }
      const l = kind === 'pictures' ? m?.models : m?.named;
      Object.assign(c, {
        who: who.value,
        model: m?.id === 'client' ? (l?.find((x) => x.on) || l?.[0])?.id || '' : '',
        hurry: false,
      });
      look();
      draw();
    },
  });
  const pick = el('select', {
    'aria-label': 'Model',
    onchange: () => {
      chosen[kind].model = pick.value;
      draw();
    },
  });
  const list = el('datalist', { id: 'compute-models' }),
    typed = el('input', {
      type: 'text',
      maxlength: '100',
      list: list.id,
      'aria-label': 'Model',
      autocomplete: 'off',
      autocapitalize: 'off',
      spellcheck: 'false',
      oninput: () => {
        chosen[kind].model = typed.value.trim();
        draw();
      },
    });
  const off = el(
    'select',
    {
      'aria-label': 'If that computer is off',
      onchange: () => {
        chosen[kind].hurry = off.value === 'stop';
        draw();
      },
    },
    el('option', { value: 'wait' }, 'Waits if it’s off'),
    el('option', { value: 'stop' }, 'Stops if it’s off'),
  );
  const row = (name, ...fields) => el('label', {}, el('span', {}, name), el('span', {}, fields));
  const cost = el('p', { class: 'compute-cost', role: 'status' }),
    all = el('input', {
      type: 'checkbox',
      onchange: () => {
        chosen[kind].cards = new Set(all.checked ? rowsOf(kind).map((x) => x.id) : []);
        draw();
      },
    }),
    allName = el('span'),
    now = el('small'),
    allRow = el('label', { class: 'compute-all' }, all, allName, now);
  const rows = el('div', { class: 'compute-cards' }),
    problem = el('small', { class: 'bad', role: 'status' });
  const go = el('button', { type: 'button', class: 'save', disabled: true, onclick: save }, 'Use');
  const dialog = el(
    'dialog',
    { class: 'connect prefs compute', 'aria-labelledby': 'compute-title' },
    el(
      'div',
      { class: 'compute-root' },
      el(
        'header',
        {},
        el('h2', { id: 'compute-title' }, boards ? 'Who runs the AI in Hetu' : 'Who runs the AI on this board'),
        iconButton('close', 'Close', () => dialog.close()),
      ),
      seg,
      el('div', { class: 'compute-choice set-form' }, row('Who', who), row('Model', pick, typed, off), list),
      allRow,
      rows,
      el(
        'footer',
        {},
        problem,
        cost,
        el('button', { type: 'button', class: 'plain', onclick: () => dialog.close() }, 'Cancel'),
        go,
      ),
    ),
  );

  function begin(k) {
    const now = boards ? state.everywhere?.[k] : board.ai?.[k],
      mine = from && aiKind(from) === k ? from : null,
      rows = rowsOf(k),
      first = rows[0]?.cards[0],
      x = mine || (now ? { ...now } : !boards && first && asRun(first, board.ai));
    const others = !now || (mine && hasOwn(board.layout.panes.find((p) => p.id === mine.id)));
    chosen[k] = {
      who: !mine && !boards && now?.all && state.everywhere?.[k] ? 'all' : x?.who || USUAL[k],
      model: x?.model || '',
      hurry: !!x?.hurry,
      cards: new Set(rows.filter((x) => others || !x.own).map((x) => x.id)),
    };
  }
  /** The models an AI has now, to choose from as they type. */
  async function look() {
    const m = makerOf(chosen[kind].who);
    if (kind !== 'words' || !m?.ready || m.named || lists.has(m.id)) return;
    lists.set(m.id, []);
    const r = await ask(`/desk/api/ai/models?who=${encodeURIComponent(m.id)}`);
    if (r.ok) {
      lists.set(m.id, r.models);
      draw();
    }
  }
  /** What it costs, beside the buttons: two lines there are as tall as they are, so nothing moves. */
  function money(c, m) {
    const usual = kind === 'words' ? 'Claude' : 'Gemini';
    if (!c.who)
      return boards
        ? `Boards keep what they have now. New ones ask ${usual}.`
        : `Cards keep what they have now. New ones ask ${usual}.`;
    const its = modelIn(c);
    if (c.who === 'client')
      return its?.plan
        ? 'Counts against your Claude plan, and runs only when you press Run.'
        : its?.away
          ? 'What comes in goes on to the service that runs this model.'
          : 'Free, on your computer. Never goes to a paid AI instead.';
    const price = kind === 'pictures' ? about(its) : '',
      key = `your ${m?.service === 'router' ? m.name : m?.company} key`;
    return price ? `Each picture costs ${price}, paid with ${key}.` : `Each answer is paid with ${key}.`;
  }
  /** What a paid AI changes for these cards, in the line over them. */
  function changes(c, on) {
    if (!c.who || c.who === 'client') return '';
    const its = modelIn(c),
      were = on.flatMap(wereOf),
      free = were.filter((x) => x.who === 'client').length,
      waits = boards ? 0 : state.cards.filter((x) => x.waitsFor && c.cards.has(x.card)).length;
    const dearer =
      kind === 'pictures' && its?.about
        ? were.filter((x) => {
            const y = x.who !== 'client' && modelIn(x)?.about?.[0];
            return y && y < its.about[0];
          }).length
        : 0;
    return [
      free
        ? `${free === were.length ? 'Free' : `${free} free`} on your computer now.${boards ? ' Any waiting there would run at once.' : ''}`
        : dearer
          ? `Costs more than now for ${many(dearer, 'card')}.`
          : '',
      waits ? `${waits} waiting would run at once.` : '',
    ]
      .filter(Boolean)
      .join(' ');
  }
  function draw() {
    const picked = chosen[kind],
      c = meant(picked),
      follows = picked.who === 'all',
      m = makerOf(c.who),
      cards = rowsOf(kind),
      models = named(m),
      mine = c.who === 'client',
      on = cards.filter((x) => c.cards.has(x.id));
    for (const b of seg.children) b.setAttribute('aria-pressed', String(b.dataset.kind === kind));
    offer(
      who,
      (boards ? everywhere() : board.ai?.[kind]) ? el('option', { value: '' }, `Up to each ${one}`) : null,
      !boards && everywhere() ? el('option', { value: 'all' }, 'Same as all of Hetu') : null,
      c.who && !m ? el('option', { value: c.who }, 'Not in Settings any more') : null,
      makers().map((y) =>
        el(
          'option',
          { value: y.id, disabled: (y.id === 'client' && !named(y)?.length) || (y.away && !y.ready) || null },
          y.ready
            ? y.name
            : y.id === 'client'
              ? `${y.name} (${named(y)?.length ? 'not connected' : 'nothing shared yet'})`
              : `${y.name} (add a key)`,
        ),
      ),
    );
    who.value = picked.who;
    pick.disabled = typed.disabled = off.disabled = !c.who || follows;
    off.hidden = !mine;
    off.value = c.hurry ? 'stop' : 'wait';
    pick.hidden = !models;
    typed.hidden = !!models;
    if (models) {
      offer(
        pick,
        !modelIn(c) ? el('option', { value: c.model }, 'Choose one') : null,
        models.map((y) => el('option', { value: y.id }, y.on === false ? `${y.name} (not connected)` : y.name)),
      );
      pick.value = modelIn(c)?.id ?? c.model;
    } else {
      if (document.activeElement !== typed) typed.value = c.model;
      typed.placeholder = !c.who ? `Each ${one}’s own` : m?.model || 'Choose one';
      fill(
        list,
        [...new Set([...(m?.models || []), ...(lists.get(m?.id) || [])])].map((v) => el('option', { value: v })),
      );
    }
    cost.textContent = money(c, m);
    now.textContent = changes(c, on);
    allRow.hidden = !cards.length;
    all.disabled = !c.who;
    all.checked = !!c.who && on.length === cards.length;
    all.indeterminate = !!c.who && on.length > 0 && on.length < cards.length;
    allName.textContent =
      cards.length === 1
        ? boards
          ? 'The board that has some'
          : 'The card here'
        : `All ${cards.length} ${one}s${boards ? '' : ' here'}`;
    const to = called(c);
    fill(
      rows,
      !cards.length
        ? el(
            'p',
            { class: 'quiet' },
            boards
              ? `No board has cards for ${kind} yet. The first ones will use this.`
              : `No cards for ${kind} are on this board yet. The ones you or an agent add will use this.`,
          )
        : cards.map((x) => {
            const was = wasOf(x),
              yes = !!c.who && c.cards.has(x.id),
              box = el('input', {
                type: 'checkbox',
                checked: yes || null,
                disabled: !c.who || null,
                onchange: () => {
                  if (box.checked) c.cards.add(x.id);
                  else c.cards.delete(x.id);
                  draw();
                  rows.querySelector(`[data-card="${x.id}"] input`)?.focus();
                },
              });
            return el(
              'label',
              { 'data-card': x.id, title: yes && was !== to ? `${x.title}: ${was} → ${to}` : x.title },
              box,
              el('b', {}, x.title, boards ? el('i', {}, many(x.cards.length, 'card')) : null),
              el('small', {}, yes && was !== to ? [`${was} → `, el('span', {}, to)] : yes ? was : `Keeps ${was}`),
            );
          }),
      cards.length && c.who
        ? el(
            'p',
            { class: 'quiet' },
            boards
              ? 'New boards use it too. You can still choose for one board, in its menu.'
              : 'New cards use it too. A board inside this one, or run by a Chain card, has its own.',
          )
        : null,
    );
    const ready = !c.who || (m && (m.ready || mine) && (models ? modelIn(c) : c.model ? MODEL.test(c.model) : m.model));
    go.disabled = busy || !ready;
    go.textContent = !c.who
      ? `Leave it to each ${one}`
      : !on.length
        ? `Use for new ${one}s`
        : on.length === cards.length && on.length > 1
          ? `Use for all ${on.length} ${one}s`
          : `Use for ${many(on.length, one)}`;
  }
  async function save() {
    const c = chosen[kind];
    busy = true;
    go.disabled = true;
    problem.textContent = '';
    const sent = {
      kind,
      who: c.who,
      model:
        (c.model && modelIn(c) !== named(makerOf(c.who))?.[0]) || c.who === 'client' || !named(makerOf(c.who))
          ? c.model
          : '',
      hurry: c.hurry,
    };
    const r = boards
      ? await ask('/desk/api/ai/everywhere', 'PUT', {
          ...sent,
          boards: [...c.cards],
          versions: Object.fromEntries(boards.map((b) => [b.id, b.version])),
        })
      : await ask(`/desk/api/boards/${encodeURIComponent(board.id)}/ai`, 'PUT', {
          ...sent,
          cards: [...c.cards],
          version: board.version,
        });
    busy = false;
    if (r.ok) {
      dialog.close();
      return saved(boards ? r.boards : r.board);
    }
    // It changed meanwhile: shown as it is now.
    if (r.boards) {
      saved(r.boards);
      boards = r.boards;
    } else if (r.board) {
      saved(r.board);
      board = { ...board, ...r.board, ai: r.board.ai };
    }
    problem.textContent = r.error || 'That didn’t save. Try again in a moment.';
    draw();
  }

  fill(
    seg,
    kinds.map((k) =>
      el(
        'button',
        {
          type: 'button',
          'data-kind': k,
          onclick: () => {
            kind = k;
            problem.textContent = '';
            look();
            draw();
          },
        },
        icon(k === 'words' ? 'chat' : 'image'),
        NAME[k],
        el('small', {}, String(cardsOf(k).length)),
      ),
    ),
  );
  let pressed = null;
  dialog.addEventListener('pointerdown', (e) => {
    pressed = e.target;
  });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog && pressed === dialog) dialog.close();
  });
  dialog.addEventListener('keydown', (e) => e.stopPropagation());
  dialog.addEventListener('input', () => {
    problem.textContent = '';
  }); // what went wrong was about the choice before this one
  dialog.addEventListener('close', () => {
    fadeAway(dialog);
    if (restore?.isConnected) restore.focus({ preventScroll: true });
  });
  const read = () => ask(`/desk/api/ai?board=${encodeURIComponent(board.id)}`);
  // A computer came, went or offers something else: shown as it is now, and what's chosen stays.
  const again = async () => {
    const r = state && (await read());
    if (!r?.ok || !dialog.open) return;
    state = r;
    draw();
  };
  addEventListener('hetu:computers', again);
  dialog.addEventListener('close', () => removeEventListener('hetu:computers', again));
  document.body.append(dialog);
  showWindow(dialog);
  const r = await read();
  if (!r.ok) {
    problem.textContent = r.error || 'That can’t be read just now. Try again in a moment.';
    return;
  }
  state = r;
  if (!state.painters) {
    kind = 'words';
    seg.hidden = true;
  } // pictures are the owner's
  for (const k of kinds) begin(k);
  look();
  draw();
  who.focus();
}
