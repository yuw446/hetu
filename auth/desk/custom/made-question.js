import { ownId } from '../boards/nest.js';
import { setOff, portsOf } from '../cords/patch.js';
import { named } from '../agents/trust.js';
import { whyLine, whyRun } from './why.js';
import { waitsHere, canAsk } from '../settings/safe.js';
// The question on a custom card before it runs, and the yes to it.

export function makeQuestion(kit) {
  const {
    sealed,
    since,
    allowed,
    late,
    UNSEALED,
    SEALS,
    stuck,
    h,
    layout,
    pane,
    see,
    trusted,
    usable,
    el,
    fill,
    iconButton,
    views,
    textOf,
    waitsSoon,
    trustWords,
    agree,
    sources,
    nameOf,
    onward,
    reach,
    safeYes,
    p,
    holder,
    said,
    v,
    report,
  } = kit;
  const button = (text, onclick, kind = 'plain') => el('button', { type: 'button', class: kind, onclick }, text);
  /** The way from a card to all it asks for, and to everything else it could be told. */
  const toAccess = () =>
    see ? iconButton('shield', 'See what it asks for', () => see(p.id), { class: 'icon to-access' }) : null;
  /** A short question in the place of the card, with its one yes. Never cut: where it doesn't fit, only the way to Access stands there. */
  function short(words, yes) {
    const box = el(
      'div',
      { class: 'gone made-held', 'data-asks': '' },
      el('div', {}, words),
      el('div', { class: 'made-choose' }, yes, toAccess()),
    );
    fill(holder, box);
    fits(box, box.firstChild, yes);
  }
  /** Look whether a question has room, now and when the card is made another size. */
  function fits(box, words, yes) {
    if (!see || !yes) return;
    const look = () => {
      if (!box.isConnected) return seen.disconnect();
      box.classList.remove('no-room');
      yes.disabled = false;
      if (
        words.scrollHeight > words.clientHeight + 1 ||
        words.scrollWidth > words.clientWidth + 1 ||
        box.scrollHeight > box.clientHeight + 1
      ) {
        box.classList.add('no-room');
        yes.disabled = true;
      }
    };
    const seen = new ResizeObserver(look);
    seen.observe(v.root);
  }
  /** Safe mode: say what the card would do, and wait. A yes is for what's said here. */
  function waitsSafe(a, force) {
    const yes = safeYes(v, a.stamp + since(v.made)),
      open =
        !sealed() && allowed(v.made, a.version) !== '1'
          ? { how: '1', fed: [...sources(v), `closed ${v.made} ${a.version}`] }
          : null;
    const list = (ids) => {
      const names = [...new Set(ids.map((id) => nameOf(id) || 'a card'))];
      return names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');
    };
    const l = layout(),
      ports = portsOf(pane(p.id)).out,
      starts = [...new Set(ports.flatMap((o) => setOff(l, p.id, o.name)))],
      gives = l.cables.filter((c) => c.from === p.id && !starts.includes(c.to)).map((c) => c.to),
      then = onward(v).filter((id) => ![...starts, ...gives].map(ownId).includes(id));
    const last = ports
      .filter((o) => o.type === 'text')
      .map((o) => textOf(p.id, o.name))
      .find((x) => x?.trim());
    v.wait = {
      id: p.id,
      kind: 'safe',
      made: v.made,
      version: a.version,
      stamp: a.stamp,
      name: a.name,
      hosts: v.hosts,
      stuck: stuck(p.id),
      safe: yes,
      yes: open,
    };
    if (v.untried) report({ waits: true });
    waitsSoon();
    const asks = () => canAsk(v.hosts.map(kit.leave), kit.sites?.mode);
    const state = () => JSON.stringify([reach(v), asks(), usable(p.id)]),
      seen = state();
    v.asksAgain = () => {
      if (v.wait?.kind === 'safe' && state() !== seen) waitsSafe(a, force);
    };
    fill(
      holder,
      waitsHere(h, {
        says: 'Not running. Safe mode is on.',
        button: 'Let it run',
        rows: [
          ['Last gave', last && (last.length > 160 ? `${last.slice(0, 160)}…` : last)],
          [
            'Code by',
            v.whose.given
              ? `someone else, in a ${v.whose.linked ? 'link' : 'file'}`
              : v.whose.by === 'you'
                ? 'you'
                : a.agent?.name
                  ? named(a.agent.name)
                  : 'an agent',
          ],
          ['Gets', list([...sources(v), ...l.cables.filter((c) => c.to === p.id).map((c) => c.from)])],
          ['Gives to', list(gives)],
          ['Can start', starts.length ? `${list(starts)}. Runs can cost money` : ''],
          ['Then', list(then)],
          ['Can ask', asks()],
          ['Used by', usable(p.id) ? 'agents too, while it runs' : ''],
        ],
        more: !sealed()
          ? el('p', { class: 'safe-more' }, 'This browser can’t seal it: its code could send out what you plug in.')
          : null,
        onclick: () => {
          yes();
          if (open) agree(p.id, v.made, a.version, open);
          v.open({ force: true });
        },
      }),
    );
  }
  /** Ask before this version opens. known: its agent is trusted, and the card got something of theirs since their last yes (fresh), or holds what's kept from agents (closed). fed: what's plugged in now, which is what a yes is for. */
  function askToOpen(a, { known, fresh, closed, force, fed }) {
    const t = v.trial,
      on = kit.editor?.id === p.id ? kit.editor : null,
      holds = on?.holds,
      made = v.made,
      agent = !t && !known && !closed && trusted ? a.agent : null;
    const yes = (how) => {
      if (t) on?.agree(holds);
      else agree(p.id, made, a.version, { how, fed });
      v.open({ force });
      // It's asked once for this code, so its other cards open too, unless something else is plugged into them.
      if (!t)
        for (const x of views)
          if (x !== v && x.wait?.kind === 'open' && x.wait.made === made && x.wait.version === a.version) x.open();
    };
    const ask = (words, ...buttons) =>
      fill(
        holder,
        el(
          'div',
          { class: 'gone made-held', 'data-asks': '' },
          el('div', {}, words),
          el('div', { class: 'made-choose' }, buttons, toAccess()),
        ),
      );
    const first = () => {
      const names = fresh.slice(0, 2).map((id) => named(nameOf(id) || 'a card')),
        more = fresh.length - names.length;
      ask(
        el(
          'div',
          {},
          known
            ? el(
                'p',
                {},
                closed
                  ? 'An agent you trust wrote this. But feedback, rows of a Records card or items from Invento reach it, which agents can’t see, so its new code asks each time.'
                  : 'An agent you trust wrote this.',
                !fresh.length
                  ? ''
                  : ` ${closed ? 'And' : 'But'} ${more ? `${names.join(', ')} and ${more} more were` : names.length > 1 ? `${names.join(' and ')} were` : `${names[0]} was`} plugged in, which you haven’t let it have yet.`,
              )
            : null,
          whyLine(el, whyRun(v)),
          el('p', {}, known ? UNSEALED : UNSEALED + SEALS),
        ),
        agent && !see ? button(`Trust ${named(agent.name)}…`, second) : null,
        button(
          'Open it here',
          late(() => yes(known ? 't' : '1')),
          'card-start',
        ),
      );
    };
    const second = () => {
      const go = button(
        'Trust it',
        late(async () => {
          go.disabled = true;
          const r = await trusted.give(made, a.stamp, [{ id: p.id, made, version: a.version, fed }]);
          if (r.ok) {
            yes('t');
            for (const x of views)
              if (x !== v && x.wait?.kind === 'open' && x.wait.made !== made && x.wait.agent?.id === agent.id) x.open(); // its other cards
            return;
          }
          go.disabled = false;
          said.textContent = r.error || 'That didn’t work. Try again.';
        }),
        'card-start',
      );
      ask(el('div', { role: 'status', class: 'made-trust' }, trustWords(agent.name)), button('Back', first), go);
    };
    if (!t)
      v.wait = {
        id: p.id,
        kind: 'open',
        made,
        version: a.version,
        stamp: a.stamp,
        name: a.name,
        hosts: v.hosts,
        stuck: stuck(p.id),
        agent,
        fresh: fresh.length,
        yes: { how: known ? 't' : '1', fed },
      };
    if (!t && v.untried) report({ waits: true });
    waitsSoon();
    first();
  }

  return { button, toAccess, short, fits, waitsSafe, askToOpen };
}
