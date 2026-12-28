import { icon } from '../shared/icons.js';
import { choicesIn, offNow } from '../shared/choices-in.js';
import { sayOnce, setOnce } from '../shared/same.js';
import { MODEL } from '../boards/layout.js';
import { aiKind } from './board-ai.js';
// Who answers a card: the button that says it, and the choice behind it.

export function makeMinds(ai) {
  const {
    call,
    pane,
    set,
    flush,
    addKey,
    routers,
    forBoard,
    el,
    fill,
    lists,
    show,
    refresh: ask,
    runs,
    follows,
    usual,
    mindOf,
  } = ai;
  /** Who answers a card: a button that says it, and the choice behind it (more). refresh(). */
  /** only: () => whether just the AIs with a decision model may be chosen. */
  function mindRow(p, only = () => false) {
    const now = () => pane(p.id) || p,
      list = el('datalist', { id: `models-${p.id}` });
    const who = el('select', {
      'aria-label': 'Who answers',
      onchange: () => {
        if (who.value === 'board') {
          set(p.id, { who: undefined, model: undefined, hurry: undefined, auto: undefined });
          said.textContent = '';
          show();
          return flush();
        }
        const m = ai.minds?.find((x) => x.id === who.value);
        // Not there yet: the API keys open on it, and the card stays as it was until there's a key. A computer that's off can be chosen, and waited for.
        if (!m || (!m.ready && !m.named?.length)) {
          who.value = follows(now()) ? 'board' : now().who || 'claude';
          if (m?.id !== 'client' && !m?.away)
            addKey(m?.service || 'router', p.id, (key) => {
              const y = ai.minds?.find((x) => x.id === (m?.id || key.id));
              if (y?.ready && pane(p.id) && (!only() || typeof y.decides === 'string')) choose(y);
            });
          return;
        }
        choose(m);
      },
    });
    const choose = (m) => {
      // One on their computer is picked by its name; the first that's connected stands in.
      set(p.id, {
        who: m.id === 'claude' ? undefined : m.id,
        model:
          (m.named?.find((x) => x.on) || m.named?.[0])?.id || (m.id === 'claude' && usual(now()) ? m.model : undefined),
      }); // Claude by its model, beside a board's choice: with neither, it would follow that.
      said.textContent = '';
      show();
      flush();
      look();
    };
    const model = el('input', {
      type: 'text',
      maxlength: '100',
      autocomplete: 'off',
      autocapitalize: 'off',
      spellcheck: 'false',
      list: list.id,
      'aria-label': 'Model',
      onkeydown: (e) => e.stopPropagation(),
      onchange: () => {
        const v = model.value.trim(),
          ok = !v || MODEL.test(v);
        said.textContent = ok ? '' : 'That isn’t a model’s name.';
        if (!ok) return;
        set(p.id, {
          model: v && v !== mindOf(now())?.model ? v : !now().who && usual(now()) ? mindOf(now())?.model : undefined,
        });
        show();
        flush();
      },
    });
    const mine = el('select', {
      'aria-label': 'Model',
      hidden: true,
      onchange: () => {
        set(p.id, { model: mine.value });
        show();
        flush();
      },
    });
    const off = el(
        'select',
        {
          'aria-label': 'If that computer is off',
          onchange: () => {
            set(p.id, { hurry: off.value === 'stop' ? true : undefined });
            flush();
          },
        },
        el('option', { value: 'wait' }, 'Wait for it'),
        el('option', { value: 'stop' }, 'Say so, and stop'),
      ),
      offRow = el('label', { hidden: true }, el('span', {}, 'If it’s off'), off);
    const auto = el(
        'select',
        {
          'aria-label': 'Whether timers and loops may use your Claude plan',
          onchange: () => {
            set(p.id, { auto: auto.value === 'any' ? true : undefined });
            flush();
          },
        },
        el('option', { value: 'press' }, 'Not allowed'),
        el('option', { value: 'any' }, 'Allowed'),
      ),
      autoRow = el('label', { hidden: true }, el('span', {}, 'Timers, loops'), auto);
    const said = el('small', { role: 'status' }),
      name = el('span'),
      where = el('small'),
      state = el('small', { role: 'status' }),
      modelRow = el('label', {}, el('span', {}, 'Model'), model, mine),
      all = forBoard
        ? el('button', { type: 'button', class: 'ai-all', onclick: () => forBoard(now()) }, 'Set for the whole board…')
        : null;
    const more = el(
      'div',
      { class: 'card-more ai-who', hidden: true },
      el('label', {}, el('span', {}, 'Who answers'), who),
      modelRow,
      offRow,
      autoRow,
      all,
      list,
      state,
      where,
      said,
    );
    const open = el(
      'button',
      {
        type: 'button',
        class: 'ai-mind',
        'aria-expanded': 'false',
        onclick: () => {
          more.hidden = !more.hidden;
          open.setAttribute('aria-expanded', String(!more.hidden));
          if (!more.hidden) {
            ask();
            look();
            more.parentElement.scrollTop = more.parentElement.scrollHeight;
          }
        },
      },
      icon('tune'),
      name,
    );
    /** What it offers now, to choose from. Those known here stand in until it has said, or when it can't. */
    async function look() {
      const m = mindOf(now());
      if (!m?.ready || m.named || lists.has(m.id) || only()) return;
      lists.set(m.id, []);
      const r = await call(`/models?who=${encodeURIComponent(m.id)}`);
      if (r.ok) lists.set(m.id, r.models);
      else {
        lists.delete(m.id);
        if (!m.models.length) said.textContent = r.error || '';
      }
      shown = '';
      refresh();
    }
    let shown = '';
    function refresh() {
      const x = runs(now()),
        m = mindOf(x),
        same = !!follows(now()),
        its0 = usual(now()),
        id = same ? 'board' : x.who || 'claude',
        lost = ai.minds && !m,
        gone = lost && id === 'client'; // their computers offer nothing any more
      const own = m?.named,
        its = own ? own.find((y) => y.id === x.model) : null;
      const called = own
        ? its?.name || 'Choose a model'
        : [m?.name || (lost ? 'Choose who answers' : 'Claude'), (!gone && x.model) || ''].filter(Boolean).join(' · ');
      sayOnce(name, called);
      setOnce(open, 'title', `Who answers: ${called}${same ? ' (as on the whole board)' : ''}`);
      if (open.dataset.same !== String(same)) {
        open.dataset.same = String(same);
        open.firstElementChild.replaceWith(icon(same ? 'board' : 'tune'));
      }
      const all = (ai.minds || []).filter((y) => !only() || typeof y.decides === 'string');
      choicesIn(
        el,
        who,
        [
          its0 && ['board', 'Board’s choice'],
          lost && !same
            ? [id, gone ? 'Your computer (nothing shared now)' : 'Not in Settings any more']
            : only() && !all.includes(m) && [id, 'Choose one'],
          ...all.map((y) => [
            y.id,
            y.ready
              ? y.name
              : y.id === 'client'
                ? `${y.name} (not connected)`
                : y.away
                  ? `${y.name} (needs the internet)`
                  : `${y.name} (add a key)`,
          ]),
          !ai.minds?.some((y) => y.away) && routers() && ['more', 'Another router or address…'],
        ],
        id,
      );
      choicesIn(
        el,
        mine,
        [
          own && !its && [x.model || '', 'Choose one'],
          ...(own || []).map((y) => [y.id, y.on ? y.name : `${y.name} (not connected)`]),
        ],
        x.model || '',
      );
      const key = JSON.stringify([only(), m?.decides, m?.models, lists.get(id)?.length, id]);
      if (key !== shown) {
        shown = key;
        fill(
          list,
          (only() ? [m?.decides].filter(Boolean) : [...new Set([...(m?.models || []), ...(lists.get(id) || [])])]).map(
            (v) => el('option', { value: v }),
          ),
        );
      }
      mine.hidden = !own;
      model.hidden = !!own;
      modelRow.hidden = same || gone;
      if (all) all.hidden = !aiKind(now());
      offRow.hidden = !own || same;
      off.value = x.hurry ? 'stop' : 'wait';
      autoRow.hidden = !its?.plan || same;
      auto.value = x.auto ? 'any' : 'press';
      if (document.activeElement !== model) model.value = x.model || '';
      setOnce(model, 'placeholder', (only() ? m?.decides : m?.model) || 'Choose one');
      const says = offNow(its, now().app === 'ai' && !x.hurry);
      if (state.textContent !== says) state.textContent = says;
      const goes = m
        ? m.id === 'client'
          ? its?.plan
            ? 'What comes in goes to Anthropic, through Claude Code on your computer, and counts against your Claude plan.'
            : its?.away
              ? 'What comes in goes through your computer to the service that runs this model.'
              : x.model?.startsWith('any/')
                ? 'What comes in goes to the one of your computers that’s on and least busy.'
                : 'What comes in goes to your own computer.'
          : `What comes in goes to ${m.company}.`
        : '';
      sayOnce(where, goes);
    }
    return { open, more, refresh };
  }

  return { mindRow };
}
