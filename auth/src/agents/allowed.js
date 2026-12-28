// Everything Fran allowed that still counts and that this server knows of, in one list with "Take back" (desk/agents/allowed.js).
//
// - Nothing is kept here. Each row is read from the store that has the yes, when the list is drawn, by the same function that decides at a use.
// - Take back names one yes by its kind, id and stamp. It ends by the function that ends it anywhere else, and then the list is read anew.
// - It isn't everything. What a browser keeps is added by the page (desk/custom/allowed-here.js), and the page names what else there is and where.
// - No row has a secret: no key or part of one, no address with a token. Names are other people's and programs' words, so they stand in quotation marks.
// - Looking needs no fresh check, and neither does taking back: that only ever allows less. No tool of an agent's reaches this.
import { CHAT } from './histories.js';
import { HARMLESS_YES } from './harmless.js';
import crypto from 'node:crypto';
import { ALL, GROUP, GROUPS_PEOPLE, PERSON } from '../../desk/agents/user-levels.js';
import { MB } from '../../desk/custom/room.js';
import { codeBack } from '../custom/code-back.js';
import { TRAVEL } from '../system/travel.js';
import { loanKind } from './allowed-loans.js';
import { readerRows } from './allowed-readers.js';
import { plain } from './live.js';
import { ALLOWED as routine } from './routines.js';
import { ONLINE } from './allowed-online.js';

const quoted = (v, max = 60) => `“${plain(plain(v, max).replace(/["“”„‟«»]/g, ' '), max) || 'no name'}”`;
const sha = (x) => crypto.createHash('sha256').update(JSON.stringify(x)).digest('base64url').slice(0, 22);
const dollars = (n) => `$${n.toFixed(2)}`;

/**
 * The kinds of yes there are. rows(hetu, email): those that count now, or a promise of them, each { id, is: what it's bound to, what, and where they apply conn, card, at,
 * until, says, over: it was taken back, and what it allowed still runs }. end(hetu, email, row): ends that one. log(row): the trail's entry,
 * for a store that writes none itself.
 */
export const KINDS = {
  routine,
  trust: {
    rows: ({ trust }, e) =>
      trust.list(e).map((t) => ({
        id: t.id,
        is: t.at,
        conn: t.conn,
        at: t.at,
        what: 'Its code opens without asking',
        says: 'In the browser where you said so, until it’s quiet for 30 days.',
      })),
    end: ({ trust }, e, r) => trust.end(e, r.id),
  },
  clips: {
    rows({ shots }, e) {
      if (!shots) return [];
      const on = shots.leave.on(e),
        busy = shots.under(e),
        STILL = 'A clip it began is still being made. That one is paid for, so it’s finished.';
      return [
        ...(on
          ? [
              {
                id: on.id,
                is: on.at,
                conn: on.conn,
                at: on.at,
                until: on.until,
                what: `Makes video clips for up to ${dollars(on.most)}`,
                says: `${dollars(on.spent)} of it is spent.${busy.includes(on.id) ? ' A clip is being made now.' : ''}`,
              },
            ]
          : []),
        ...busy
          .filter((id) => id !== on?.id)
          .map((id) => ({ id, is: 0, over: true, what: 'Made video clips', says: STILL })),
      ];
    },
    end: ({ shots }, e, r) => shots.leave.end(e, { id: r.id }),
  },
  // What a connected app is allowed is asked of the process that has it (apps.js), so these come a moment later.
  yolo: {
    async rows({ apps }, e) {
      const until = (await apps?.allowed(e))?.yolo;
      return until
        ? [
            {
              id: 'yolo',
              is: until,
              until,
              what: 'YOLO mode: AIs change things in your connected apps without asking',
              says: 'Only those you let change things. What deletes for good, shares, pays or sends still asks.',
            },
          ]
        : [];
    },
    end: ({ apps }, e) => apps.yolo(e, false),
  },
  'app-skip': {
    rows: async ({ apps }, e) =>
      ((await apps?.allowed(e))?.skips ?? []).map((s) => ({
        id: s.app,
        is: s.at,
        at: s.at,
        what: `AIs go ahead in the app ${quoted(s.name)} without asking`,
        says: 'Only those you let in there. What deletes for good, shares, pays or sends still asks.',
      })),
    end: ({ apps }, e, r) => apps.setSkips(e, r.id, false),
  },
  'app-session': {
    rows: async ({ apps }, e) =>
      ((await apps?.allowed(e))?.sessions ?? []).map((s) => ({
        id: `${s.app} ${s.conn} ${s.tool}`,
        is: s.since,
        conn: s.conn,
        at: s.since,
        until: s.until,
        what: `${s.tool ? `Uses ${quoted(s.tool)}` : 'Changes things'} in ${quoted(s.name)} without asking`,
        says: 'For this session. What deletes for good, shares, pays or sends still asks.',
      })),
    end({ apps }, e, r) {
      const [app, conn, ...tool] = r.id.split(' ');
      return apps.end(e, { app, conn, tool: tool.join(' ') });
    },
  },
  'app-change': {
    rows: async ({ apps }, e) =>
      ((await apps?.allowed(e))?.lets ?? [])
        .filter((l) => l.changes)
        .map((l) => ({
          id: `${l.app} ${l.conn}`,
          is: l.changes,
          conn: l.conn,
          at: l.changes,
          what: `May change things in the app ${quoted(l.name)}`,
          says: 'It asks first, unless a session or YOLO mode is on, or that app goes ahead without asking. Taken back, it can still look things up there.',
        })),
    end({ apps }, e, r) {
      const [app, conn] = r.id.split(' ');
      return apps.letChange(e, app, conn, false);
    },
  },
  app: {
    rows: async ({ apps }, e) =>
      ((await apps?.allowed(e))?.lets ?? []).map((l) => ({
        id: `${l.app} ${l.conn}`,
        is: l.at,
        conn: l.conn,
        at: l.at,
        what: `Uses the app ${quoted(l.name)}`,
        says: `Only the tools you switched on there.${l.changes ? ' Taken back, it can’t change things there either.' : ''}`,
      })),
    end({ apps }, e, r) {
      const [app, conn] = r.id.split(' ');
      return apps.letIn(e, app, conn, false);
    },
  },
  'gate-auto': {
    rows: ({ boardGate }, e) =>
      (boardGate?.given(e) ?? []).map(({ conn, at }) => ({
        id: conn,
        is: at,
        conn,
        at,
        what: 'Changes your boards without asking',
        says: 'For a day after it read from a connected app or a web page, it still asks.',
      })),
    end: ({ boardGate }, e, r) => boardGate.set(e, { conn: r.conn, auto: false }),
  },
  'board-users': {
    rows: ({ boardGate }, e) =>
      (boardGate?.users.beyond(e) ?? []).map(({ board, name, who, at }) => ({
        id: `${board} ${who}`,
        is: at,
        ...(who === GROUP ? {} : { conn: who }),
        at,
        what: `${who === GROUP ? 'Agents may do' : 'May do'} more than usual ${board === ALL ? 'on all boards' : `on the board ${quoted(name)}`}`,
        says:
          board === ALL
            ? 'A board’s shield has the rest, under Users, All boards. Taken back, it’s as it was before, and what you forbade there stays.'
            : 'Its shield has the rest, under Users. Taken back, it’s as on your other boards, and what you forbade there stays.',
      })),
    end({ boardGate }, e, r) {
      const at = r.id.lastIndexOf(' ');
      return boardGate.users.takeBack(e, r.id.slice(0, at), r.id.slice(at + 1));
    },
  },
  'chat-reader': readerRows(quoted),
  'board-people': {
    rows: ({ boardPeople }, e) =>
      (boardPeople?.beyond(e) ?? []).map(({ board, name, who, at }) => ({
        id: `${board} ${who}`,
        is: at,
        at,
        what: `${GROUPS_PEOPLE[who] ? GROUPS_PEOPLE[who].name : quoted(who.slice(PERSON.length))} may do more than look on the board ${quoted(name)}`,
        says: 'When you share it live to work on together. Its shield has the rest, under Users.',
      })),
    end({ boardPeople }, e, r) {
      const at = r.id.lastIndexOf(' ');
      return boardPeople.takeBack(e, r.id.slice(0, at), r.id.slice(at + 1));
    },
  },
  'new-versions': {
    rows({ undoing }, e) {
      const at = undoing?.since(e);
      return at
        ? [
            {
              id: 'on',
              is: at,
              at,
              what: 'AIs’ new versions of your cards go in without asking',
              says: 'You can go back each time. What asks a new site, or needs you for another reason, still waits.',
            },
          ]
        : [];
    },
    end: ({ undoing }, e) => undoing.set(e, false),
  },
  'board-auto': {
    rows({ agent }, e) {
      const on = agent?.offers?.given(e);
      return on
        ? [
            {
              id: on.computer,
              is: on.at,
              at: on.at,
              what: 'Claude Code changes your boards from chats without asking',
              says: 'A chat that has read text from outside Hetu still asks.',
            },
          ]
        : [];
    },
    end: ({ agent }, e) => agent.offers.allow(e, false),
  },
  access: {
    rows: ({ asks }, e) =>
      asks.allowed(e).map((a) => ({
        id: a.id,
        is: a.stamp,
        conn: a.conn,
        at: a.at,
        until: a.until,
        what: 'One thing, once',
        says: `You were asked: ${a.asks}`,
      })),
    end: ({ asks }, e, r) => asks.takeBack(e, r.id),
  },
  files: {
    rows: ({ fetchers }, e) =>
      (fetchers?.list(e) ?? []).map(({ conn, at }) => ({
        id: conn,
        is: at,
        conn,
        at,
        what: 'Fetches files from your boards and notes',
        says: 'Whole files, without asking each time. Not from private cards and notes. Taken back, a download that runs stops too.',
      })),
    end: ({ fetchers }, e, r) => fetchers.takeBack(e, r.conn),
  },
  history: {
    rows: ({ histories }, e) =>
      (histories?.list(e) ?? []).map(({ card, conn, name, upTo, at }) => ({
        id: `${card} ${conn}`,
        is: [upTo, at],
        ...(conn === CHAT ? {} : { conn }),
        at,
        what: `${conn === CHAT ? 'Claude Code, in the card’s chat, reads' : 'Reads'} what ${name} had in it before`,
        up_to: upTo,
        says: '',
      })),
    end({ histories }, e, r) {
      const [card, conn] = r.id.split(' ');
      return histories.takeBack(e, card, conn);
    },
  },
  use: {
    rows({ uses, auth }, e) {
      if (!uses || !auth.isOwner(e)) return [];
      const key = (x) => `${x.card} ${x.by}`,
        yeses = uses.yeses(e),
        has = new Set(yeses.map(key)),
        busy = new Map(uses.busy(e).map((c) => [key(c), c]));
      const row = (x, more) => ({
        id: key(x),
        card: x.card,
        ...(x.by ? { by: x.by } : {}),
        what: x.by ? 'Is used by a card' : 'Is used by every connected AI',
        ...more,
      });
      return [
        ...yeses.map((r) =>
          row(r, {
            is: r.stamp,
            at: r.at,
            says: [
              `They know it as ${quoted(r.name)}.`,
              r.may === 'change' ? 'It may change rows.' : '',
              busy.has(key(r)) ? 'It’s being used now.' : '',
            ]
              .filter(Boolean)
              .join(' '),
          }),
        ),
        ...[...busy.values()]
          .filter((c) => !has.has(key(c)))
          .map((c) => row(c, { is: 0, over: true, says: 'A use that had begun is still running.' })),
      ];
    },
    end({ uses }, e, r) {
      const [card, caller] = r.id.split(' ');
      return uses.set(e, card, { on: false, ...(caller ? { caller } : {}) });
    },
  },
  loan: loanKind(quoted),
  harmless: HARMLESS_YES,
  judge: {
    rows({ judge, auth }, e) {
      const s = judge && auth.isOwner(e) && judge.mode(e) === 'decide' ? judge.mode(e) : '';
      return s
        ? [
            {
              id: 'judge',
              is: s,
              what: 'A board says yes for you when AIs use cards',
              says: 'The board “What agents may do”. Taken back, you’re asked each time.',
            },
          ]
        : [];
    },
    end: ({ judge }, e) => judge.set(e, { mode: 'off' }),
    log: () => ({ do: 'board-decides', mode: 'off' }),
  },
  more: {
    rows: ({ more }, e) =>
      (more?.gave(e) ?? []).map((r) => ({
        id: `${r.kind} ${r.at}`,
        is: r.n,
        at: r.at,
        until: r.until,
        what: `${r.n} more ${r.what} for all AIs`,
      })),
    end({ more }, e, r) {
      const [kind, at] = r.id.split(' ');
      return more.takeBack(e, kind, Number(at));
    },
  },
  runs: {
    rows: ({ ai }, e) =>
      (ai?.runsGiven.gave(e) ?? []).map((r) => ({
        id: String(r.at),
        is: r.n,
        at: r.at,
        until: r.until,
        what: `${r.n} more runs for your AI cards`,
      })),
    end: ({ ai }, e, r) => ai.runsGiven.takeBack(e, Number(r.id)),
    log: () => ({ do: 'more-ended', kind: 'runs', why: 'person' }),
  },
  code: {
    rows: ({ made, auth }, e) =>
      (made && auth.isOwner(e) ? made.list(e) : [])
        .filter((a) => a.given && !a.held)
        .map((a) => ({
          id: a.id,
          is: made.get(e, a.id).stamp,
          at: 0,
          what: `Runs someone else’s code: ${quoted(a.name)}`,
          says: 'Taken back, it stops everywhere, and its yeses for sites and keys end.',
        })),
    end: (hetu, e, r) => codeBack(hetu, e, r.id, r.is),
    log: (r) => ({ do: 'code-off', artifact: r.id, version: String(r.is).slice(0, 16) }),
  },
  ...ONLINE,
  key: {
    rows: ({ keys, auth }, e) =>
      (keys && auth.isOwner(e) ? keys.yeses(e) : []).map((k) => ({
        id: `${k.key} ${k.card}`,
        is: [k.stamp, k.at],
        card: k.card,
        at: k.at,
        what: `Uses your ${quoted(k.name)} key`,
        says: `What’s plugged into it can be sent to ${k.host}.`,
      })),
    end({ keys }, e, r) {
      const [key, card] = r.id.split(' ');
      return keys.refuse(e, key, card);
    },
    log(r) {
      const [key, card] = r.id.split(' ');
      return { do: 'key-off', key, card };
    },
  },
  cord: {
    rows({ gate, keys }, e) {
      if (!gate || !keys) return [];
      const { paused } = gate.state(e),
        names = new Map(keys.list(e).map((k) => [k.id, k.name]));
      return gate.yeses(e).map((c) => ({
        id: `${c.board} ${c.via} ${c.card}`,
        is: [c.key, c.stamp, c.at],
        card: c.card,
        at: c.at,
        what: `Uses your ${quoted(names.get(c.key) || 'removed')} key`,
        says: `By the Key card that’s plugged in.${paused.includes(c.via) ? ' That key is paused now.' : ''} Taken back, the cord stays and asks again.`,
      }));
    },
    end({ gate }, e, r) {
      const [board, via, card] = r.id.split(' ');
      return gate.takeBack(e, { board, via, card });
    },
  },
  room: {
    rows: ({ made, auth }, e) =>
      (made && auth.isOwner(e) ? made.room.cards(e) : [])
        .map((c) => ({ ...c, ...made.room.about(e, c.card) }))
        .filter((c) => c.most)
        .map((c) => ({
          id: c.card,
          is: [c.most, c.at],
          card: c.card,
          at: c.at,
          what: `Keeps up to ${Math.round(c.most / MB)} MB in Hetu`,
          says: 'Taken back, it can still read what’s there, and add nothing.',
        })),
    end: ({ made }, e, r) => made.room.end(e, r.id),
    log: (r) => ({ do: 'room-off', card: r.id }),
  },
  page: {
    rows: ({ browsers }, e) =>
      (browsers?.yeses(e) ?? []).map((y) => ({
        id: y.card,
        is: [y.host, y.at],
        card: y.card,
        at: y.at,
        until: y.until,
        what: `Agents can read ${y.host}`,
        says: 'Also what only you can see there, until the page goes to another site.',
      })),
    end: ({ browsers }, e, r) => browsers.takeBack(e, r.id),
  },
  travel: TRAVEL,
};

/** hetu: the server's parts by their names there. What isn't set up has no rows. */
export function makeAllowed(hetu) {
  const { desk, live, trail } = hetu;
  /** For the desk: { rows, lost }. lost: kinds that couldn't be read just now, so that the list never looks whole when it isn't. */
  async function list(email) {
    const e = String(email).toLowerCase(),
      names = new Map(live.state(e).connections.map((c) => [c.conn, c.name])),
      on = new Map(
        desk.list(e).flatMap((b) => b.layout.panes.map((p) => [p.id, { board: b.id, at: b.name, pane: p }])),
      ),
      lost = [];
    const cardOf = (id) => {
      const x = on.get(id);
      return x
        ? { id, board: x.board, name: plain(x.pane.name || x.pane.title, 60), app: x.pane.app, on: plain(x.at, 60) }
        : { id, name: '' };
    };
    const each = Object.entries(KINDS).map(async ([kind, k]) => {
      try {
        return (await k.rows(hetu, e)).map(({ is, card, by, conn, ...r }) => ({
          ...r,
          kind,
          stamp: sha([kind, r.id, is]),
          ...(conn ? { ai: { conn, name: names.get(conn) || '' } } : {}),
          ...(card ? { card: cardOf(card) } : {}),
          ...(by ? { by: cardOf(by) } : {}),
        }));
      } catch (err) {
        console.error('what’s allowed:', kind, String(err.message || err));
        lost.push(kind);
        return [];
      }
    });
    return { rows: (await Promise.all(each)).flat(), lost };
  }
  /** End one: { kind, id, stamp } as the list had it. gone: whether it's off the list now. still: what it allowed is still running. */
  async function back(email, b) {
    const e = String(email).toLowerCase(),
      same = (r) => r.kind === b.kind && r.id === b.id && r.stamp === b.stamp;
    if (!Object.hasOwn(KINDS, String(b?.kind))) return { status: 404, error: 'There’s no yes of that kind.' };
    const k = KINDS[b.kind],
      row = (await k.rows(hetu, e)).find((r) => !r.over && r.id === b.id && sha([b.kind, r.id, r.is]) === b.stamp);
    if (!row)
      return { ...(await list(e)), status: 409, error: 'That changed or ended just now. This is the list as it is.' };
    const end = async () => {
      const r = await k.end(hetu, e, row);
      return r?.status ? r : { status: 200 };
    };
    const r = k.log ? await trail.around({ ...k.log(row), who: e }, end, { safer: true, kind: 'grant' }) : await end();
    live.poke(e);
    const now = await list(e);
    if (r.status !== 200) return { ...now, status: r.status, error: r.error || 'That didn’t work. Try again.' };
    const gone = !now.lost.includes(b.kind) && !now.rows.some((x) => same(x) && !x.over);
    return { status: 200, gone, still: now.rows.some((x) => x.kind === b.kind && x.id === b.id && x.over), ...now };
  }
  return { list, back };
}
