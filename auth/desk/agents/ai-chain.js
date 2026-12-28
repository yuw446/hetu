// What joins a chain to others: the card that's set off from outside, the one that runs another board's chain, and that chain's two ends.

export function makeChains(ai) {
  const {
    call,
    when,
    h,
    boardId,
    pane,
    boards,
    open,
    set,
    flush,
    el,
    fill,
    iconButton,
    setIcon,
    cards,
    refresh,
    add,
    start,
    answerEl,
    ended,
    busyRow,
    tell,
    power,
  } = ai;
  /** A webhook: an address of its own, and whatever is sent there starts a chain. */
  function hookView(p) {
    const now = () => pane(p.id) || p;
    const on = iconButton('power', 'Turn on', async () => {
      set(p.id, { on: now().on ? undefined : true });
      view.refresh();
      await flush();
      if (now().on) await ask();
      refresh();
    });
    const url = el('input', {
      type: 'text',
      readonly: 'readonly',
      'aria-label': 'Its address',
      onfocus: () => url.select(),
    });
    const COPY = 'Copy the address. Send text or JSON to it with POST.';
    const copy = iconButton(
      'copy',
      'Copy the address',
      async () => {
        try {
          await navigator.clipboard.writeText(url.value);
          setIcon(copy, 'check', 'Copied');
          view.told = 'Copied';
        } catch {
          url.select();
          view.told = 'Press ⌘C to copy it';
        }
        view.refresh();
        setTimeout(() => {
          setIcon(copy, 'copy', 'Copy the address', COPY);
          view.told = '';
          view.refresh();
        }, 1500);
      },
      { title: COPY },
    );
    const fresh = el(
      'button',
      { type: 'button', title: 'Make a new address. The old one stops working.', onclick: () => ask(true) },
      'New address',
    );
    const said = el('span', { class: 'card-said', role: 'status' }),
      out = el('div', { class: 'ai-out' }),
      busy = busyRow(p);
    const row = el('div', { class: 'ai-way' }, url, copy);
    busy.root.append(fresh);
    const view = {
      id: p.id,
      shown: null,
      root: el(
        'div',
        { class: 'card-root' },
        el('div', { class: 'card-look text wide' }, row, out),
        busy.root,
        el('div', { class: 'card-bar' }, on, busy.more, said, busy.count),
      ),
    };
    async function ask(another = false) {
      const r = await call(`/cards/${p.id}/hook`, 'POST', { board: boardId(), fresh: another });
      view.trouble = r.ok ? '' : r.error;
      if (r.ok) url.value = `${location.origin}/hook/${r.token}`;
      view.refresh();
    }
    view.refresh = () => {
      const x = now(),
        c = cards.get(p.id);
      busy.refresh();
      power(on, x.on);
      h.turns(p.id, { on: !!x.on, problem: view.trouble, flip: () => on.click() });
      fresh.hidden = row.hidden = !x.on || !url.value;
      view.root.closest('.pane')?.classList.toggle('working', !!x.on);
      tell(
        view.root,
        view.trouble || view.told || (x.on ? 'On. Keep the address to yourself.' : 'Off'),
        !!view.trouble,
      );
      const key = `${!!x.on} ${c?.answeredAt} ${c?.answer}`;
      if (view.shown === key) return;
      view.shown = key;
      fill(
        out,
        c?.answeredAt
          ? [el('p', { class: 'card-empty' }, `Last came ${when(c.answeredAt)}`), c.answer ? answerEl(c.answer) : null]
          : el(
              'p',
              { class: 'card-empty' },
              x.on
                ? 'What’s sent to this address starts the chain, and shows here.'
                : 'Turn it on to get an address that starts the chain.',
            ),
      );
    };
    if (now().on) ask();
    return add(view);
  }
  /** A chain in one card: which board's chain it runs, how it is going, and what it last gave out. */
  function chainView(p) {
    const now = () => pane(p.id) || p;
    const pick = el('select', {
      'aria-label': 'Which chain',
      onchange: () => {
        set(p.id, { board: pick.value || undefined, title: boards().find((b) => b.id === pick.value)?.name });
        view.refresh();
        flush();
      },
    });
    const go = iconButton(
      'play',
      'Run',
      async () => {
        const busy = cards.get(p.id)?.state;
        if (busy && busy !== 'idle') {
          const r = await call('/stop', 'POST', { board: boardId(), card: p.id });
          view.trouble = view.unstopped = r.ok ? '' : r.error || 'It didn’t stop. Try again.';
          await refresh();
          return view.refresh();
        }
        go.disabled = true;
        view.trouble = await start(p.id);
        go.disabled = false;
        view.refresh();
      },
      { class: 'icon card-go' },
    );
    const inside = iconButton('open', 'Open the chain’s board', () => open(now().board));
    const said = el('span', { class: 'card-said', role: 'status' }),
      out = el('div', { class: 'card-look text ai-out' }),
      bar = el('div', { class: 'card-bar' }, go, inside, pick, said);
    const view = { id: p.id, list: '', shown: null, root: el('div', { class: 'card-root' }, out, bar) };
    view.refresh = () => {
      const x = now(),
        c = cards.get(p.id),
        all = boards(),
        there = all.some((b) => b.id === x.board),
        busy = !!c && c.state !== 'idle';
      ended(view, c);
      const list = JSON.stringify([all, x.board]);
      if (list !== view.list) {
        view.list = list;
        fill(
          pick,
          there ? null : el('option', { value: '' }, x.board ? 'Its board is gone' : 'Choose a chain'),
          all.map((b) => el('option', { value: b.id }, b.name)),
        );
        pick.value = there ? x.board : '';
      }
      inside.hidden = !there;
      go.hidden = !there;
      setIcon(go, busy ? 'stop' : 'play', busy ? 'Stop' : 'Run');
      go.classList.toggle('on', busy);
      view.root.closest('.pane')?.classList.toggle('working', c?.state === 'running');
      tell(
        view.root,
        view.unstopped ||
          (busy ? (c.state === 'running' ? 'Running…' : 'Waiting its turn…') : '') ||
          view.trouble ||
          c?.problem ||
          (c?.way === 'none' ? 'Last time, nothing reached its Out card.' : c?.answeredAt ? when(c.answeredAt) : ''),
        !!view.unstopped || (!busy && !!(view.trouble || c?.problem)),
      );
      const none = all.length
        ? 'What the chain gives out shows here.'
        : 'Fold a chain first: right-click one of its cards. Or put an In card on another board.';
      pick.hidden = !all.length && !x.board;
      if (view.shown === (c?.answer || none)) return;
      view.shown = c?.answer || none;
      fill(out, c?.answer ? answerEl(c.answer) : el('p', { class: 'card-empty' }, none));
    };
    return add(view);
  }
  /** The two ends of a chain that other boards use as one card. In can be tried out with some text. */
  function endView(p) {
    const enter = p.app === 'enter',
      said = el('span', { class: 'card-said', role: 'status' }),
      out = el('div', { class: 'ai-out' });
    const text = el('textarea', {
      class: 'ai-ask',
      'data-use': '',
      rows: '2',
      maxlength: '16000',
      'aria-label': 'Text to try the chain with',
      placeholder: 'Try it with some text',
    });
    text.addEventListener('keydown', (e) => e.stopPropagation());
    const go = iconButton(
      'play',
      'Try it',
      async () => {
        go.disabled = true;
        const problem = await start(p.id, text.value.trim());
        tell(view.root, problem, !!problem);
        go.disabled = false;
      },
      { class: 'icon card-go' },
    );
    const view = {
      id: p.id,
      shown: null,
      root: el(
        'div',
        { class: 'card-root' },
        el('div', { class: 'card-look text wide' }, enter ? text : null, out),
        enter ? el('div', { class: 'card-bar' }, go, said) : null,
      ),
    };
    view.refresh = () => {
      const c = cards.get(p.id);
      if (view.shown === (c?.answer || '')) return;
      view.shown = c?.answer || '';
      fill(
        out,
        view.shown
          ? [
              el('p', { class: 'card-empty' }, `Last ${enter ? 'in' : 'out'}, ${when(c.answeredAt)}`),
              answerEl(view.shown),
            ]
          : el(
              'p',
              { class: 'card-empty' },
              enter
                ? 'What’s plugged into this chain’s card comes in here.'
                : 'What reaches this goes out of this chain’s card.',
            ),
      );
    };
    return add(view);
  }

  return { hookView, chainView, endView };
}
