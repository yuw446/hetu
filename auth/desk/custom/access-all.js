// The whole board's page in Access (access.js), and "Allow all": every yes that's listed above it, each as its own request, so the server looks at each as if it
// were pressed alone. What they said "not now" to is never among them, nor is a link or words that need a look of their own (access-links.js), and neither are the sites and keys of a card with someone else's code: it runs first, and each of those
// has a yes of its own.
import { everyName, heading } from '../agents/uses.js';
import { inQuotes, whyClass } from './why.js';

/** kit: what access.js draws and asks with. */
export function makeWhole(kit) {
  const {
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
    covers: lists,
    stood,
    going,
  } = kit;
  /** What a yes is for, and the words it's asked in: another question is another key (pressing.js). */
  const runKey = (w) =>
      JSON.stringify([
        w.id,
        w.kind,
        w.made,
        w.stamp,
        w.version,
        w.fed,
        w.yes?.fed,
        about(w.id)?.run?.words,
        about(w.id)?.run?.why,
      ]),
    askKey = (x) => JSON.stringify([x.card, x.host, x.key, x.room, x.stamp, x.fed, x.says, x.why]);
  const isStrange = (a) => !!(a.whose.held || a.whose.given || a.whose.linked);
  /** The yeses to sites, keys and room these cards ask for, also what one that waits to run asks next: { card, host, key, room, fed, stamp, says, refused, strange, label, go }.
   *  strange: its code is someone else's. */
  const yesesOf = (some) =>
    some.flatMap(({ p, a }) =>
      a
        ? [...a.needs, ...a.next].flatMap((x) => {
            const yes = x.counts && x.acts.find((y) => y.yes);
            return yes ? [{ ...x, card: p.id, strange: isStrange(a), label: yes.label, go: yes.go }] : [];
          })
        : [],
    );
  /** What a waiting card asks first, as an icon: [icon, what it says aloud]. */
  const askSign = (c) => {
    if (c.a.run) return ['code', 'Runs code'];
    if (c.a.ticks) return ['check', 'Changes a note'];
    if (c.a.hears) return ['mic', 'Listens'];
    const x = c.a.needs.find((n) => n.counts);
    if (x.link) return [x.icon, x.icon === 'search' ? 'Searches the web' : 'Asks a site'];
    if (x.room) return ['disk', 'Keeps files'];
    return yesesOf([c]).length ? ['globe', 'Asks a site'] : ['key', 'Needs a key'];
  };
  /** Those "Allow all" gives: never one they said "not now" to, for a stranger's card, or for one that isn't let run. */
  const asksOf = (some) =>
    yesesOf(some.filter((c) => !(c.a?.run && (c.a.notNow || c.a.run.w.last)))).filter(
      (x) => !x.refused && !x.strange && !x.link,
    );
  /** Let these run, then give the yeses that were listed: none that came since, and none they said "not now" to while they waited. Answers what went wrong, or ''. */
  async function allowAll(runs, asks) {
    const no = new Set(),
      still = runs.filter((w) => !about(w.id)?.notNow);
    if (still.length) no.add(await does.start(still));
    for (const x of asks) {
      const a = about(x.card);
      if (a?.run || a?.needs.some((y) => y.host === x.host && y.refused)) continue; // it didn't get to run, or they said no
      const wrong = await x.go();
      if (wrong) no.add(`${nameOf(x.card)}: ${wrong}`);
    }
    no.delete('');
    return [...no].slice(0, 2).join(' ');
  }
  /** While a board loads the list grows. A press then counts at once, for what had stood there long enough to be seen. The rest stays listed. */
  const allButton = (runs, asks, text, kind) => {
    const alone = runs.length ? 'Let it run' : 'Allow',
      asked = new Map([...runs.map((x) => [x, runKey(x)]), ...asks.map((x) => [x, askKey(x)])]), // as it's drawn now, whatever changes until the press
      had = (at) => (x) => stood(asked.get(x), at);
    return button(
      text || (runs.length + asks.length > 1 || going('Allow all', 'all') ? 'Allow all' : alone), // the same word until it's done
      (at) => {
        const w = runs.filter(had(at)),
          y = asks.filter(had(at));
        if (w.length || y.length) press(() => allowAll(w, y));
      },
      kind || 'v-go',
      { key: 'all' },
    );
  };
  const some = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;
  /** How much one press covers. The list above it scrolls, so what's in it may be out of view. */
  const covers = (runs, asks) => {
    const keys = asks.filter((x) => x.key).length,
      rooms = asks.filter((x) => x.room).length,
      sites = asks.length - keys - rooms,
      out = [sites && some(sites, 'site'), keys && some(keys, 'key')].filter(Boolean);
    const all = [
      runs.length && `runs ${some(runs.length, 'card')}`,
      out.length && `allows ${out.join(' and ')}`,
      rooms && `gives ${some(rooms, 'card')} storage`,
    ]
      .filter(Boolean)
      .join(', ');
    return `${all[0].toUpperCase()}${all.slice(1)}.`;
  };
  /** The row with "Allow all". more: other buttons in it. */
  const allFoot = (runs, asks, ...more) => {
    lists([...runs.map(runKey), ...asks.map(askKey)]);
    return el(
      'footer',
      { class: 'v-foot' },
      el('p', { class: 'v-quiet a-covers' }, covers(runs, asks)),
      more,
      allButton(runs, asks),
    );
  };
  /** What a yes lets out, or how much it lets a card keep, in the words of the list beside "Allow all", and what its maker says that's for. */
  const lets = (x, silent = false) =>
    el(
      'small',
      {},
      x.room
        ? `Keeps up to ${x.room} MB on Hetu`
        : el('span', { class: 'a-out' }, x.key ? `Uses your ${x.key} key at ${x.host}` : `Sends to ${x.host}`),
      x.why === null || (silent && !x.why) ? '' : [' ', el('span', { class: whyClass(x.why) }, inQuotes(x.why))],
    );
  const plugged = (ids) =>
    ids.length ? `${heading(ids)}: ${everyName(ids.map(nameOf)).join(', ')}.` : 'Nothing of yours is plugged in.';

  function whole(all) {
    const { list, writer, sealed } = does.toRun(),
      later = list.filter((w) => about(w.id)?.notNow), // they said "not now", so only their own button lets them run
      last = list.filter((w) => w.last && !later.includes(w)),
      queue = list.filter((w) => !later.includes(w) && !last.includes(w)),
      found = labels(panes()),
      names = (ids) => {
        const some = [...new Set(ids.map(nameOf))];
        return some.length > 4 ? `${some.slice(0, 4).join(', ')} and ${some.length - 4} more` : some.join(', ');
      };
    const asks = asksOf(all),
      open = yesesOf(all.filter((c) => !c.a?.run)), // of cards that run
      refused = open.filter((x) => x.refused),
      strangers = open.filter((x) => x.strange && !x.refused),
      links = open.filter((x) => x.link && !x.refused),
      rooms = asks.filter((x) => x.room),
      running = asks.filter((x) => !x.room && !queue.some((w) => w.id === x.card)),
      alone = all.filter((c) => waits(c) && !c.a.run && !yesesOf([c]).length);
    // What's the same for many cards is said once, above them: only a card that stopped the page has words of its own.
    const said = (l) =>
        row(
          l.key === 'leak'
            ? { ...l, name: `Gets ${l.gets}`, says: `${names(l.cards)}.` }
            : { ...l, says: `${l.says} ${names(l.cards)}.` },
        ),
      runOf = (w) => about(w.id)?.run,
      safe = queue.some((w) => w.kind === 'safe'),
      seal =
        sealed || (!queue.length && !found.some((l) => l.key === 'leak'))
          ? ''
          : 'This browser can’t fully seal custom cards, so their code could send out what’s plugged in. Chrome or Edge on a computer can.',
      quoted = [...queue.map((w) => runOf(w)?.why), ...[...asks, ...open].map((x) => x.why)].some(Boolean),
      strange = queue.filter((w) => w.kind === 'held').length,
      // What's true of every card in a list is said once, over it. Where they differ, each card says its own.
      whys = [
        ...queue.flatMap((w) => [w, ...(about(w.id)?.next || [])].map((x) => (x === w ? runOf(w)?.why : x.why))),
        ...[...asks, ...open].map((x) => x.why),
      ],
      silent = whys.length > 1 && whys.every((x) => x === ''),
      theirs = queue.length > 1 && strange === queue.length,
      unfed = theirs && queue.every((w) => !w.fed.length),
      sendsNone = running.length > 1 && running.every((x) => !x.fed.length);
    /** A stranger's ask, with a yes of its own. */
    const asked = (x) =>
      row(
        {
          icon: x.icon || (x.room ? 'disk' : x.key ? 'key' : 'globe'),
          out: !x.room,
          name: nameOf(x.card),
          says: x.room || x.link ? x.says : `${x.says} ${plugged(x.fed)}`,
          why: x.why,
        },
        button(x.label, () => press(x.go, '', x.card), 'v-plain', { key: askKey(x) }),
      );
    return [
      head('The whole board', board.name),
      el(
        'div',
        { class: 'v-changes' },
        says(),
        seal || safe || quoted || silent
          ? el(
              'p',
              { class: 'v-quiet' },
              [
                safe ? 'Safe mode is on in this browser, so no card’s code runs until you say so.' : '',
                seal,
                silent ? 'No maker gave a reason.' : '',
                quoted ? 'What’s in quotes is what their makers say, and Hetu hasn’t checked it.' : '',
              ]
                .filter(Boolean)
                .join(' '),
            )
          : null,
        section(
          queue.length === 1 ? 'A card waits to run' : `${queue.length} cards wait to run`,
          queue.length
            ? [
                strange
                  ? el(
                      'p',
                      { class: 'v-quiet' },
                      theirs ? 'Someone else wrote them. ' : '',
                      unfed ? 'Nothing of yours is plugged in. ' : '',
                      'Hetu doesn’t know this code. It can set off the cards it’s plugged into, and an AI card there costs money.',
                    )
                  : null,
                el(
                  'ul',
                  { class: 'a-runs' },
                  queue.map((w) => {
                    const p = panes().find((x) => x.id === w.id),
                      its = asks.filter((x) => x.card === w.id),
                      more = (about(w.id)?.next || []).filter((x) => x.counts && !its.some((y) => y.host === x.host)),
                      said = [...its, ...more].map((x) => x.host),
                      out = p ? labels([p]).filter((l) => l.out && l.key !== 'leak' && !said.includes(l.host)) : [];
                    return el(
                      'li',
                      {},
                      p ? badgeOf(p) : null,
                      el(
                        'span',
                        {},
                        el('b', {}, nameOf(w.id)),
                        runOf(w)?.why === null || (silent && !runOf(w)?.why)
                          ? null
                          : el('small', { class: whyClass(runOf(w)?.why) }, inQuotes(runOf(w)?.why)),
                        w.kind === 'held' && !unfed
                          ? el('small', {}, `${theirs ? '' : 'Someone else wrote it. '}${plugged(w.fed)}`)
                          : null,
                        w.kind === 'start' ? el('small', {}, runOf(w)?.words[0] || '') : null,
                        its.map((x) => lets(x, silent)),
                        more.map((x) => el('small', {}, `Asks you about ${x.host} once it runs.`)),
                        out.map((l) => el('small', { class: 'a-out' }, l.name)),
                      ),
                    );
                  }),
                ),
              ]
            : [],
        ),
        section(
          running.length === 1
            ? 'A card asks to send something out'
            : `${running.length} questions about sending things out`,
          running.length
            ? [
                sendsNone ? el('p', { class: 'v-quiet' }, 'Nothing of yours is plugged into these cards.') : null,
                el(
                  'ul',
                  { class: 'a-runs' },
                  running.map((x) => {
                    const p = panes().find((y) => y.id === x.card);
                    return el(
                      'li',
                      {},
                      p ? badgeOf(p) : null,
                      el(
                        'span',
                        {},
                        el('b', {}, nameOf(x.card)),
                        lets(x, silent),
                        sendsNone ? null : el('small', {}, plugged(x.fed)),
                      ),
                    );
                  }),
                ),
              ]
            : [],
        ),
        section(
          rooms.length === 1 ? 'A card asks for storage' : `${rooms.length} cards ask for storage`,
          rooms.length
            ? el(
                'ul',
                { class: 'a-runs' },
                rooms.map((x) => {
                  const p = panes().find((y) => y.id === x.card);
                  return el(
                    'li',
                    {},
                    p ? badgeOf(p) : null,
                    el('span', {}, el('b', {}, nameOf(x.card)), lets(x, silent)),
                  );
                }),
              )
            : [],
        ),
        asks.length > rooms.length
          ? el(
              'p',
              { class: 'v-quiet' },
              'What’s in a card and what’s plugged into it can be sent to the site under its name. It asks again if its code changes.',
            )
          : null,
        section(
          links.length === 1 ? 'A card asks for a link or a search' : 'Links and searches, each with its own yes',
          links.map(asked),
        ),
        section('Someone else’s cards ask to send things out', strangers.filter((x) => !x.room).map(asked)),
        section('Someone else’s cards ask for storage', strangers.filter((x) => x.room).map(asked)),
        section(
          'Start these last, one by one',
          last.map((w) =>
            row(
              {
                icon: 'code',
                name: nameOf(w.id),
                says: 'It draws with the graphics card, so it’s among the likeliest to have stopped the page. “Allow all” leaves it out.',
              },
              button('Let it run', () => press(() => does.start([w]), '', w.id), 'v-plain', { key: runKey(w) }),
            ),
          ),
        ),
        section(
          'You said not now',
          later.map((w) =>
            row(
              { icon: 'code', name: nameOf(w.id), says: 'To run its code. “Allow all” leaves it out.' },
              button('Let it run', () => press(() => does.start([w]), '', w.id), 'v-plain', { key: runKey(w) }),
            ),
          ),
          refused.map((x) =>
            row(
              {
                icon: x.room ? 'disk' : x.key ? 'key' : 'globe',
                out: !x.room,
                name: nameOf(x.card),
                says: `${x.says} “Allow all” leaves it out.`,
                why: x.why,
              },
              button(x.label, () => press(x.go, '', x.card), 'v-plain', { key: askKey(x) }),
            ),
          ),
        ),
        section(
          'Needs you on its own',
          alone.length
            ? el(
                'ul',
                { class: 'a-runs' },
                alone.map((c) =>
                  el('li', {}, badgeOf(c.p), el('span', {}, el('b', {}, nameOf(c.p.id)), el('small', {}, small(c)))),
                ),
              )
            : [],
        ),
        section(
          'Can leave your device, or cost money',
          found.some((l) => l.out)
            ? found.filter((l) => l.out).map(said)
            : row({
                icon: 'shield',
                name: 'Nothing asks to',
                says: `No card here is set to ask a site, an AI or a webhook.${found.some((l) => l.key === 'code') ? ' That’s what they ask for, not a promise about what their code does.' : ''}`,
              }),
        ),
        section(
          'Uses something here',
          found.filter((l) => !l.out && l.key !== 'code').map(said),
          found.some((l) => ['camera', 'mic', 'screen', 'midi'].includes(l.key))
            ? el(
                'p',
                { class: 'v-quiet' },
                'Your browser asks for the camera, the microphone and the screen itself, and only its own settings take that back.',
              )
            : null,
        ),
        section('Runs code', found.filter((l) => l.key === 'code').map(said)),
      ),
      queue.length || asks.length
        ? allFoot(
            queue,
            asks,
            trustButton(writer),
            queue.length && asks.length ? allButton(queue, [], 'Only let them run', 'v-plain') : null,
          )
        : '',
    ];
  }

  return { yesesOf, asksOf, askSign, allFoot, whole, runKey, askKey };
}
