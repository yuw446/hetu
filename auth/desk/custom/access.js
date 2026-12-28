// Access, a tab of "This board" (board-cards.js): what each card asks for, what they allowed and when, with a way to take it back, and what reaches it.
// Every yes a custom card needs is here, whether it's given here or on the card: made.js keeps and asks them, and this only shows them and passes presses on.
// The page of the whole board, with "Allow all", is in access-all.js.
// What the cards can use is worked out from the cards themselves (labels.js). No tool of an agent's opens this, scrolls it or answers in it.
import { FILE_OPEN } from '../agents/uses.js';
import { labelsOf } from './labels.js';
import { makeWhole } from './access-all.js';
import { makeStanding, makeLine } from './pressing.js';
import { makeRow } from './access-row.js';
import { makeActs, makeSites, sitesLine } from './access-sites.js';

/** The tab: { list, panel, load(), changed(), gone() }. about(id): what made.js knows of a custom card (accessOf), or null. does: { toRun(only), start(list), trust(list, off: not these), notNow(id) }.
 * panes(): the board's cards, also those inside boards and stacks on it. feeds(pane): the cards that reach one, however far. at: the card to open first, or ''. */
export function accessPart(
  frame,
  { el, fill, icon, iconButton, board, panes, about, does, nameOf, badgeOf, kindOf, feeds, rules = null, at = '' },
) {
  let chosen = at || 'all',
    drawn = { list: '', panel: '' },
    order = [],
    buttons = [], // those of the panel as it's drawn: { key, node }
    lists = [], // what "Allow all" there covers
    pressed = '', // the button whose press is being taken
    down = false, // a finger or the mouse is down, so what's under it stays
    told = '',
    bad = false,
    code = null;
  const list = el('div', { class: 'v-list' }),
    panel = el('section', { class: 'v-panel', 'aria-label': 'What it asks for', tabindex: '-1' });
  const standing = makeStanding();
  /** key: what a press on it means, all of it: another question has another key. go(at) gets the time of the press. */
  const button = (text, go, kind = 'v-plain', { key = text, ...more } = {}) => {
    const its = `${chosen} ${text} ${key}`;
    const node = el(
      'button',
      {
        type: 'button',
        class: kind,
        ...line.held(its),
        ...more,
        onclick: (e) => {
          if (!standing.takes(its, e.timeStamp)) return;
          pressed = its;
          go(e.timeStamp);
        },
      },
      text,
    );
    buttons.push({ key: its, node });
    return node;
  };
  const labels = (some) =>
    labelsOf(some, { hosts: (p) => about(p.id)?.hosts || [], feeds, sealed: does.toRun().sealed });
  const row = makeRow({ el, icon });
  const section = (name, ...inside) =>
    inside.flat().some(Boolean) ? el('section', { class: 'a-part' }, el('h4', {}, name), inside.flat()) : null;
  const line = makeLine({
    does: async ({ go, fine, on }) => {
      panel.setAttribute('aria-busy', 'true');
      let no = '';
      try {
        no = (await go()) || '';
      } catch {
        no = 'That didn’t work. Try again.';
      }
      await rules?.load(); // a yes on a card can have changed the board's lists too
      // What went wrong stays until they press something else, also when others in the line went well.
      if (no || (!bad && on === chosen)) told = no || fine;
      bad ||= !!no;
    },
    changed() {
      if (!line.busy()) panel.removeAttribute('aria-busy');
      drawn.panel = '';
      if (!down) draw(true); // else once it's let go
    },
  });
  /** Do what was pressed, after what was pressed before it, and say what went wrong. The button shows at once that it was heard. card: the one it's for, when it's for one. */
  function press(go, fine = '', card = '') {
    if (!line.busy()) {
      told = '';
      bad = false;
    }
    buttons.find((b) => b.key === pressed)?.node.setAttribute('aria-busy', 'true');
    line.add({ key: pressed, card, go, fine, on: chosen });
  }
  const redraw = () => {
    drawn.panel = '';
    draw(true);
  };
  /** "Not now" goes at once, and before a yes to that card that still waits its turn. */
  const notNow = (id) => {
    line.drop(id);
    does.notNow(id);
    redraw();
  };
  // A button that's changed for another between the press and the release takes no click.
  for (const side of [list, panel])
    side.addEventListener('pointerdown', () => {
      down = true;
      const up = () => {
        removeEventListener('pointerup', up);
        removeEventListener('pointercancel', up);
        setTimeout(() => {
          down = false;
          draw();
        }, 80); // by touch the click comes a moment later
      };
      addEventListener('pointerup', up);
      addEventListener('pointercancel', up);
    });

  /** The cards that ask for something, have something, or can use something, each where it was first shown, so none moves under a press. */
  function cards() {
    const all = panes()
      .map((p) => {
        const a = about(p.id);
        return { p, a, labels: labels([p]) };
      })
      .filter((c) => c.a?.run || c.a?.needs.length || c.a?.allowed.length || c.labels.length);
    for (const c of all) if (!order.includes(c.p.id)) order.push(c.p.id);
    return all.sort((x, y) => order.indexOf(x.p.id) - order.indexOf(y.p.id));
  }
  const waits = (c) => !!(c.a?.run || c.a?.ticks || c.a?.hears || c.a?.needs.some((x) => x.counts));
  /** How a question is drawn: one for room in Hetu, or one that lets something out to a site. */
  const signOf = (x) =>
    x.room
      ? { icon: 'disk', name: `Storage, up to ${x.room} MB` }
      : { icon: x.icon || 'globe', out: true, name: x.host };
  /** A waiting card shows what it asks for, in its own colour, in place of its icon. */
  const badge = (c) => {
    const at = badgeOf(c.p);
    if (!waits(c)) return at;
    const [sign, says] = askSign(c);
    fill(at, icon(sign));
    at.setAttribute('role', 'img');
    at.setAttribute('aria-label', says);
    return at;
  };
  const small = (c) =>
    c.a?.run
      ? c.a.run.kind === 'held'
        ? 'Someone else’s code'
        : ''
      : c.a?.ticks
        ? 'To tick a box in a note'
        : c.a?.hears
          ? 'To use the microphone'
          : waits(c)
            ? yesesOf([c]).length || c.a.needs.some((x) => x.link)
              ? [signOf(c.a.needs.find((x) => x.counts)).name].map((x) => (x === nameOf(c.p.id) ? kindOf(c.p) : x))[0]
              : `Needs a key for ${c.a.needs.find((x) => x.counts).host}`
            : c.a?.allowed.length
              ? c.a.allowed.map((x) => x.name).join(', ')
              : c.labels.map((l) => l.name).join(', ');
  const item = (id, badge, name, under, dot) =>
    el(
      'button',
      {
        type: 'button',
        class: 'v-item',
        'data-id': id,
        'aria-current': id === chosen ? 'true' : null,
        onclick: () => choose(id, true),
      },
      badge,
      el('span', { class: 'v-what' }, el('span', { class: 'v-name' }, name), under ? el('small', {}, under) : null),
      dot
        ? el('span', {
            class: 'a-dot',
            role: 'img',
            'aria-label': under ? 'Waits for you' : 'Waits for you, to run its code',
          })
        : null,
    );
  function choose(id, open = false) {
    chosen = id;
    told = '';
    bad = false;
    code = null;
    drawn = { list: '', panel: '' };
    draw(true);
    if (open) {
      frame.open(true);
      if (frame.small()) panel.focus({ preventScroll: true });
    }
  }
  const back = () => {
    frame.open(false);
    list.querySelector('[aria-current]')?.focus();
  };
  const head = (name, under, ...more) =>
    el(
      'header',
      { class: 'v-head' },
      iconButton('back', 'All cards', back, { class: 'icon v-back' }),
      el('div', {}, el('h3', {}, name), el('small', {}, under)),
      more,
    );
  const says = () => (told ? el('p', { class: bad ? 'v-told bad' : 'v-told', role: 'status' }, told) : null);

  const trustButton = (writer) =>
    writer
      ? button(`Trust ${writer.name}…`, () => {
          code = 'trust';
          redraw();
        })
      : null;
  const { yesesOf, asksOf, askSign, allFoot, whole, runKey, askKey } = makeWhole({
    el,
    board,
    panes,
    about,
    does,
    nameOf,
    badgeOf,
    labels,
    button,
    row,
    section,
    head,
    says,
    press,
    waits,
    small,
    trustButton,
    covers: (keys) => {
      lists = keys;
    },
    stood: standing.covers,
    going: (text, key) => line.has(`${chosen} ${text} ${key}`),
  });
  function trusting() {
    const only = ['all', 'sites'].includes(chosen) ? '' : chosen,
      { list: queue, writer } = does.toRun(only);
    if (!writer) {
      code = null;
      return only ? one(cards().find((c) => c.p.id === only)) : whole(cards());
    }
    const asked = queue.map(runKey);
    lists = asked;
    return [
      only ? head(nameOf(only), 'Who wrote it') : head('The whole board', board.name),
      el('div', { class: 'v-changes' }, says(), el('div', { class: 'a-part' }, writer.says)),
      el(
        'footer',
        { class: 'v-foot' },
        button('Back', () => {
          code = null;
          redraw();
        }),
        button(
          'Trust it',
          (at) => {
            const some = queue.filter((w, i) => standing.covers(asked[i], at)),
              had = some.filter((w) => about(w.id)?.notNow); // before this press, so it's meant for them too
            if (some.length)
              press(async () => {
                // It can wait its turn, and "Not now" can be pressed for one of them meanwhile.
                const off = some.filter((w) => !had.includes(w) && about(w.id)?.notNow),
                  on = some.filter((w) => !off.includes(w)),
                  no = on.length ? await does.trust(on, off) : '';
                code = null;
                return no;
              });
          },
          'v-go',
          { key: writer.name },
        ),
      ),
    ];
  }
  const actsOf = makeActs({ button, askKey, notNow, press, close: () => frame.close() });
  const takeBack = ({ p }, x) =>
    x.back
      ? button('Take back', () => press(x.back, 'Taken back. It asks again if it needs it.'), 'v-plain', {
          key: `${p.id} ${x.id}`,
          'aria-label': `Take back: ${x.name}`,
        })
      : null;
  const sites = makeSites({
    ...{ el, icon, iconButton, head, says, section, nameOf, kindOf, takeBack, redraw, board, button, press, rules },
    acts: actsOf,
  });
  function one(c) {
    const { p, a } = c,
      { run } = a || {},
      runs = run && !a.notNow ? [run.w] : [],
      mine = asksOf([c]);
    const asks = !a
      ? []
      : [
          run
            ? row(
                {
                  icon: 'code',
                  name:
                    run.kind === 'held'
                      ? 'Run someone else’s code'
                      : run.kind === 'start'
                        ? 'Start it again'
                        : 'Run its code',
                  says: run.words.join(' '),
                  why: run.why,
                },
                a.notNow ? null : button('Not now', () => notNow(p.id), 'v-plain', { key: runKey(run.w) }),
                trustButton(does.toRun(p.id).writer),
                button('Let it run', () => press(() => does.start([run.w]), '', p.id), 'v-go', { key: runKey(run.w) }),
              )
            : null,
          a.code
            ? el(
                'div',
                { class: 'a-acts' },
                button(typeof code === 'string' ? 'Hide its code' : 'Read its code', async () => {
                  code = typeof code === 'string' ? null : await a.code();
                  redraw();
                }),
              )
            : null,
          a.code && typeof code === 'string'
            ? el('pre', { class: 'made-code a-code', tabindex: '0', 'aria-label': 'This card’s code' }, code)
            : null,
          a.ticks
            ? row({ icon: 'note', name: 'Tick a box in a note', says: 'It asks on the card, where you pressed.' })
            : null,
          a.hears
            ? row({
                icon: 'mic',
                name: a.hears === 'mic' ? 'Use the microphone' : 'See how loud a microphone is',
                says: 'It asks on the card.',
                why: a.hears === 'mic' ? a.hearsWhy : null,
              })
            : null,
          ...a.next.map((x) => row({ ...signOf(x), name: `Then: ${signOf(x).name}`, says: x.says, why: x.why })),
          ...a.needs.map((x) =>
            row(
              {
                ...signOf(x),
                why: x.why,
                says: [x.says, ...x.acts.map((y) => y.says)].filter(Boolean).join(' '),
              },
              ...actsOf(c, x),
            ),
          ),
        ];
    const uses = c.labels.filter(
      (l) =>
        !(
          l.key === 'site' &&
          (a?.allowed.some((x) => x.id.endsWith(` ${l.host}`)) ||
            [...(a?.needs || []), ...(a?.next || [])].some((x) => x.host === l.host))
        ) && !(a && (a.made ? ['code'] : ['asks', 'site', 'seek']).includes(l.key)),
    );
    return [
      head(nameOf(p.id), `${kindOf(p)}${a?.name && a.name !== nameOf(p.id) ? `, “${a.name}”` : ''}`),
      el(
        'div',
        { class: 'v-changes' },
        says(),
        section('Asks now', asks),
        section(
          'Allowed',
          (a?.allowed || []).map((x) => row(x, takeBack(c, x))),
        ),
        section(
          'Can use',
          uses.map((l) => row(l)),
        ),
        a?.reaches
          ? section(
              'What reaches it',
              a.reaches.length
                ? a.reaches.map((x) => {
                    if (x.id.startsWith(FILE_OPEN))
                      return row({ icon: 'clip', name: x.name, says: 'A file that’s open' });
                    const q = panes().find((y) => y.id === x.id || y.id.endsWith(`.${x.id}`));
                    return row({
                      icon: q ? labels([q])[0]?.icon || 'cord' : 'cord',
                      name: x.name,
                      says: !q ? 'On another board' : kindOf(q) === x.name ? '' : kindOf(q),
                    });
                  })
                : el(
                    'p',
                    { class: 'v-quiet' },
                    'Nothing of yours is plugged into it or open in it, straight or through other cards.',
                  ),
            )
          : null,
      ),
      runs.length + mine.length > 1 ? allFoot(runs, mine) : '',
    ];
  }
  /** Draw what's new. The same again isn't drawn, and nothing changes under a press or while one is carried out, unless they did something there themselves (theirs). */
  function draw(hers = false) {
    if (!hers && (down || line.busy())) return;
    const all = cards(),
      said = sitesLine(all, rules),
      key = (c) => [c.p.id, nameOf(c.p.id), waits(c), small(c), c.a?.run?.why],
      its = JSON.stringify([chosen, said, all.map(key)]);
    if (chosen !== 'all' && !(chosen === 'sites' && said) && !all.some((c) => c.p.id === chosen)) {
      chosen = 'all';
      return draw(hers);
    }
    if (its !== drawn.list) {
      drawn.list = its;
      const held = list.contains(document.activeElement) ? document.activeElement.dataset.id : '',
        top = list.scrollTop,
        group = (name, some, dot) =>
          some.length
            ? el(
                'section',
                { class: 'v-day' },
                el('h3', {}, name),
                some.map((c) => item(c.p.id, badge(c), nameOf(c.p.id), small(c), dot)),
              )
            : null;
      fill(
        list,
        el(
          'section',
          { class: 'v-day' },
          item(
            'all',
            el('span', { class: 'badge' }, icon('shield')),
            'The whole board',
            'Everything it asks for',
            false,
          ),
          said
            ? item('sites', el('span', { class: 'badge' }, icon('globe')), 'Sites', said, /\d wait/.test(said))
            : null,
        ),
        group('Waiting for you', all.filter(waits), true),
        group(
          'Allowed',
          all.filter((c) => !waits(c) && c.a?.allowed.length),
        ),
        group(
          'Can use something',
          all.filter((c) => !waits(c) && !c.a?.allowed.length),
        ),
      );
      list.scrollTop = top;
      if (held) list.querySelector(`[data-id="${CSS.escape(held)}"]`)?.focus({ preventScroll: true });
    }
    const c = all.find((x) => x.p.id === chosen),
      { list: queue, writer } = does.toRun();
    const face = JSON.stringify([
      chosen,
      yesesOf(all),
      told,
      code,
      chosen === 'sites' && [rules?.all(), all.map(({ a }) => a && [a.needs, a.allowed])],
      c
        ? [key(c), c.labels, c.a && { ...c.a, run: c.a.run?.words }]
        : [queue.map((w) => [w.id, w.stamp, w.fed, about(w.id)?.notNow]), writer?.name, labels(panes()), all.map(key)],
    ]);
    if (face === drawn.panel) return;
    drawn.panel = face;
    const was = panel.querySelector('.v-changes')?.scrollTop || 0,
      focus = panel.contains(document.activeElement),
      typing = focus && document.activeElement.matches('input') && document.activeElement,
      held = buttons.find((b) => b.node === document.activeElement)?.key;
    buttons = [];
    lists = [];
    fill(panel, ...(code === 'trust' ? trusting() : c ? one(c) : chosen === 'sites' ? sites(all) : whole(all)));
    const box = panel.querySelector('.v-changes');
    if (box) box.scrollTop = was;
    if (focus)
      (typing?.isConnected ? typing : buttons.find((b) => b.key === held)?.node || panel).focus({
        preventScroll: true,
      });
    standing.drawn(
      buttons.map(({ key, node }) => {
        const r = node.getBoundingClientRect();
        return { key, at: [r.x, r.y, r.width, r.height] };
      }),
      lists,
    );
    for (const { key, node } of buttons) if (!standing.stands(key)) node.classList.add('a-soon');
  }
  return {
    list,
    panel,
    load() {
      draw(true);
      rules?.load().then(() => draw());
      if (at) frame.open(true);
    },
    changed: () => draw(),
  };
}
