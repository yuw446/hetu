import { MAX_QUESTION, MAX_WAYS, OUTLETS, SURE, asksOne, waysOf } from '../cords/switch-rules.js';
import { decidedOf } from './decided.js';
import { icon } from '../shared/icons.js';
import { late } from '../shared/late.js';
// The Ask card, which waits for a person's answer, and the Route card, which sends what comes in one of several ways.

export function makeWays(ai) {
  const {
    when,
    boardId,
    pane,
    set,
    flush,
    el,
    fill,
    iconButton,
    setIcon,
    cards,
    refresh,
    add,
    decided,
    answerEl,
    mindRow,
    tell,
  } = ai;
  /** Ask me first: each chain that has come this far shows what it brings, with Yes and No. */
  function askView(p) {
    const said = el('span', { class: 'card-said', role: 'status' }),
      out = el('div', { class: 'card-look text ai-out' }),
      bar = el('div', { class: 'card-bar' }, said);
    const view = { id: p.id, shown: '', root: el('div', { class: 'card-root' }, out, bar) };
    const edits = new Map(); // chain → its text as changed here, not sent yet
    const decide = async (chain, yes, buttons) => {
      for (const b of buttons) b.disabled = true;
      const r = await decided({
        board: boardId(),
        card: p.id,
        chain,
        yes,
        ...(yes && edits.has(chain) ? { text: edits.get(chain) } : {}),
      });
      if (r.ok) edits.delete(chain);
      view.trouble = r.ok ? '' : r.error || 'That didn’t go through. Try again.';
      view.shown = '';
      refresh();
    };
    /** What one chain brings, to read or, after the pencil, to change before saying yes. */
    function brought(a) {
      const body = el('div'),
        pencil = iconButton('pencil', 'Change it first', () => {
          if (edits.has(a.chain)) edits.delete(a.chain);
          else edits.set(a.chain, a.text);
          draw();
          (body.querySelector('textarea') || pencil).focus();
        });
      const draw = () => {
        const changing = edits.has(a.chain),
          text = changing
            ? el('textarea', {
                class: 'ai-ask ai-change',
                'data-use': '',
                rows: '8',
                maxlength: '16000',
                'aria-label': 'What goes on when you say yes',
                oninput: () => edits.set(a.chain, text.value),
                onkeydown: (e) => e.stopPropagation(),
              })
            : null;
        if (text) text.value = edits.get(a.chain);
        setIcon(pencil, changing ? 'undo' : 'pencil', changing ? 'Leave it as it was' : 'Change it first');
        fill(body, text || (a.text ? answerEl(a.text) : el('p', {}, 'Nothing came with it.')));
      };
      draw();
      return { body, pencil };
    }
    view.refresh = () => {
      const c = cards.get(p.id),
        asking = c?.asking || [];
      view.root.closest('.pane')?.classList.toggle('asking', asking.length > 0);
      tell(
        view.root,
        view.trouble ||
          (asking.length > 1
            ? `${asking.length} chains are waiting for you.`
            : asking.length
              ? 'A chain is waiting for you.'
              : c?.problem
                ? `Last time: ${c.problem}`
                : c?.answer
                  ? `You last said yes ${when(c.answeredAt)}.`
                  : ''),
        !!view.trouble || (!asking.length && !!c?.problem),
      );
      const now = JSON.stringify([asking, c?.answer]);
      if (now === view.shown || (document.activeElement?.matches('textarea') && out.contains(document.activeElement)))
        return; // not while they're writing in it
      view.shown = now;
      for (const chain of edits.keys()) if (!asking.some((a) => a.chain === chain)) edits.delete(chain);
      fill(
        out,
        asking.length
          ? asking.map((a) => {
              const { body, pencil } = brought(a);
              const yes = el(
                'button',
                { type: 'button', class: 'ai-yes', onclick: late(() => decide(a.chain, true, [yes, no])) },
                icon('check'),
                'Yes',
              );
              const no = el(
                'button',
                { type: 'button', onclick: late(() => decide(a.chain, false, [yes, no])) },
                icon('close'),
                'No',
              );
              return el(
                'div',
                { class: 'ai-asking', 'data-asks': '' },
                el('p', { class: 'card-empty' }, when(a.at)),
                body,
                // Feedback: the sender's own words, to check what the AI made of them.
                a.ticket
                  ? el(
                      'details',
                      { class: 'ai-run' },
                      el('summary', {}, 'What they wrote'),
                      el('p', { class: 'ai-wrote' }, a.ticket.text),
                    )
                  : null,
                el('div', { class: 'ai-bar' }, yes, no, pencil),
              );
            })
          : c?.answer
            ? answerEl(c.answer)
            : el(
                'p',
                { class: 'card-empty' },
                'A chain that gets here waits for your yes, even when this page is closed.',
              ),
      );
    };
    return add(view);
  }
  /** An If (one way) or a Switch (more): what to look for, one line for each way out, and which way the last text went. */
  function routeView(p) {
    const now = () => pane(p.id) || p;
    const by = el(
        'select',
        {
          'aria-label': 'How to tell',
          onchange: () => {
            const x = now(),
              to = by.value === 'words' ? undefined : by.value,
              able = (ai.minds || []).filter((m) => typeof m.decides === 'string');
            // A decision model is another kind of AI: the first there's a key for stands in, and a model chosen for the one kind isn't kept for the other.
            const first = able.find((m) => m.id === x.who && m.ready) || able.find((m) => m.ready) || able[0];
            set(p.id, {
              by: to,
              ...(to && to !== x.by ? { who: to === 'model' ? first?.id : undefined, model: undefined } : {}),
              ...(to === 'model' ? {} : { sure: undefined }),
            });
            view.refresh();
            flush();
          },
        },
        el('option', { value: 'words' }, 'Has a word'),
        el('option', { value: 'claude' }, 'AI decides'),
        el('option', { value: 'model' }, 'Decision model'),
      ),
      mind = mindRow(p, () => now().by === 'model');
    const sure = el(
        'select',
        {
          'aria-label': 'How sure it has to be',
          onchange: () => {
            set(p.id, { sure: Number(sure.value) === SURE ? undefined : Number(sure.value) });
            view.refresh();
            flush();
          },
        },
        [0.6, 0.7, 0.8, 0.9, 0.95, 0.99].map((n) => el('option', { value: n }, `${Math.round(n * 100)}% sure`)),
      ),
      needs = el('label', { hidden: true }, el('span', {}, 'At least'), sure);
    mind.more.prepend(needs);
    const question = el('input', {
      type: 'text',
      class: 'ai-question',
      maxlength: String(MAX_QUESTION),
      'aria-label': 'Question',
      placeholder: 'What to decide, such as “How urgent is this?”',
      oninput: () => {
        set(p.id, { question: question.value.trim() ? question.value : undefined });
        view.refresh();
      },
      onkeydown: (e) => e.stopPropagation(),
    });
    const rows = el('div', { class: 'ai-ways' }),
      beyond = el(
        'p',
        { class: 'card-empty', hidden: true },
        `From ${OUTLETS + 1} on, an option has no socket of its own. Choice says which it was.`,
      );
    const more = iconButton('plus', 'Add a way out', () => {
      ways([...waysOf(now()), '']);
      rows.querySelector('.ai-way:last-child input')?.focus();
    });
    const said = el('span', { class: 'card-said', role: 'status' }),
      out = el('div', { class: 'ai-out' }),
      choice = el('div', { class: 'ai-decided', hidden: true }),
      bar = el('div', { class: 'card-bar' }, more, by, mind.open, said);
    const view = {
      id: p.id,
      rows: '',
      shown: null,
      root: el(
        'div',
        { class: 'card-root' },
        el('div', { class: 'card-look text wide' }, el('div', {}, question, rows, beyond), el('div', {}, choice, out)),
        mind.more,
        bar,
      ),
    };
    /** without: the place of a way taken away, whose cords go with it. */
    const ways = (list, without) => {
      set(p.id, { ways: list }, without);
      view.refresh();
    };
    const nameOf = (way) =>
      way === 'else'
        ? waysOf(now()).length < 2
          ? 'No'
          : 'Otherwise'
        : way === 'unsure'
          ? 'Not sure'
          : waysOf(now()).length < 2
            ? 'Yes'
            : `Way ${way.slice(1)}`;
    view.refresh = () => {
      const x = now(),
        list = waysOf(x),
        c = cards.get(p.id),
        claude = asksOne(x),
        model = x.by === 'model';
      needs.hidden = !model;
      if (document.activeElement !== sure)
        sure.value = String(
          [0.6, 0.7, 0.8, 0.9, 0.95, 0.99].reduce((a, b) =>
            Math.abs(b - (x.sure ?? SURE)) < Math.abs(a - (x.sure ?? SURE)) ? b : a,
          ),
        );
      mind.refresh();
      mind.open.hidden = !claude;
      if (!claude) {
        mind.more.hidden = true;
        mind.open.setAttribute('aria-expanded', 'false');
      }
      by.value = claude ? x.by : 'words';
      more.hidden = list.length >= MAX_WAYS;
      question.hidden = !claude;
      beyond.hidden = list.length <= OUTLETS;
      if (question !== document.activeElement && question.value !== (x.question || ''))
        question.value = x.question || '';
      const key = JSON.stringify([list.length, claude, !!x.question]);
      if (key !== view.rows) {
        view.rows = key;
        fill(
          rows,
          list.map((w, i) =>
            el(
              'div',
              { class: 'ai-way' },
              list.length > 1 ? el('span', { 'aria-hidden': 'true' }, String(i + 1)) : null,
              el('input', {
                type: 'text',
                value: w,
                maxlength: '200',
                'aria-label': list.length > 1 ? `Way ${i + 1}` : 'What to look for',
                placeholder: !claude
                  ? 'book, novel, comic'
                  : !x.question
                    ? 'It’s about a book'
                    : list.length > 1
                      ? 'An answer'
                      : 'Yes',
                oninput: (e) => {
                  const l = [...waysOf(now())];
                  l[i] = e.target.value;
                  ways(l);
                },
                onkeydown: (e) => e.stopPropagation(),
              }),
              list.length > 1
                ? iconButton('close', `Remove way ${i + 1}`, () =>
                    ways(
                      waysOf(now()).filter((_, k) => k !== i),
                      i,
                    ),
                  )
                : null,
            ),
          ),
        );
      }
      [...rows.querySelectorAll('input')].forEach((n, i) => {
        if (n !== document.activeElement && n.value !== list[i]) n.value = list[i];
      });
      const d = claude ? decidedOf(x, c) : null;
      [...rows.children].forEach((n, i) => n.classList.toggle('ai-chosen', !!d && !d.changed && d.picked === i + 1));
      choice.hidden = !claude;
      const told = JSON.stringify([claude, d, d && when(c.answeredAt)]);
      if (view.told !== told) {
        view.told = told;
        fill(
          choice,
          el('b', {}, d ? d.says : 'Nothing decided yet'),
          el('span', {
            class: 'ai-sure',
            hidden: !model,
            style: { '--at': String(d?.sure ?? 0) },
            'aria-hidden': 'true',
          }),
          el(
            'small',
            {},
            !d
              ? 'What it picks shows here.'
              : [
                  d.sure === null ? '' : `${Math.round(d.sure * 100)}% sure`,
                  d.lean && `leaned to “${d.lean}”`,
                  d.who && `by ${d.who}`,
                  when(c.answeredAt),
                ]
                  .filter(Boolean)
                  .join(', '),
          ),
          d?.changed
            ? el('small', { class: 'ai-changed' }, 'The options changed since. Run it again to decide by them.')
            : null,
        );
      }
      const busy = c && c.state !== 'idle',
        last = c?.way ? `${nameOf(c.way)}, ${when(c.answeredAt)}` : '';
      view.root.closest('.pane')?.classList.toggle('working', c?.state === 'running');
      const no = c?.problem || (claude && c?.keyNo) || '';
      tell(
        view.root,
        busy
          ? c.state === 'running' && claude
            ? 'Deciding…'
            : 'Waiting its turn…'
          : no || (last && claude ? nameOf(c.way) : last),
        !busy && !!no,
        busy || no ? undefined : last && `Last went to ${last}${model && c.by ? `. ${c.by}` : ''}`,
      );
      by.title = model
        ? 'Each time, an AI made only for deciding says how well each line fits. When it isn’t sure enough, what came in goes out the last way. That counts as one run'
        : claude
          ? 'Each time, an AI reads what comes in and picks the first line that fits. That counts as one run'
          : 'What comes in goes on by the first line that has a word in it';
      const came = JSON.stringify([claude, c?.answer || '']);
      if (view.shown === came) return;
      view.shown = came;
      fill(
        out,
        claude && c?.answer ? el('p', { class: 'ai-came' }, 'What came in') : null,
        c?.answer ? answerEl(c.answer) : null,
      );
    };
    return add(view);
  }

  return { askView, routeView };
}
