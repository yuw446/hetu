import { KINDS, NOT_FOR_AGENTS, setsOf } from './kinds.js';
import { MAX_ROUNDS, METERS, STARTERS } from '../../desk/cords/patch.js';
import { MAX_QUESTION, MAX_WAYS } from '../../desk/cords/switch-rules.js';
import { goesRound } from '../../desk/boards/nest.js';
import { isDeskCard } from '../../desk/cards/happen-rules.js';
import { DRUMS } from '../../desk/sound/synth-rules.js';
import { MOST as STYLE_MOST, PARTS as STYLE_PARTS, titled } from '../../desk/cards/style-rules.js';
import { FILTERS } from '../../desk/video/filters.js';
import { kindNamed } from '../../desk/cards/howto.js';
import { FROM, madeWeb } from '../../desk/cards/howto-web.js';
import { pageIn, wordsIn } from '../../desk/cards/source-rules.js';
import { PLACED } from '../agents/access.js';
import { callFrom } from './call-set.js';
import { outputsAsked, outputsLost } from './made-blocks.js';
import { UNREAD_FIELDS, arrangeFrom, fieldsFrom } from './field-set.js';
import { unread, UNREAD } from '../boards/unread.js';
// The settings an agent may give a card, checked.

/** The cards that show Fran's things and tasks. An agent puts one on a board with nothing chosen: which item or list it shows is Fran's to say, on the card. */
const HERS = { item: 'Invento', items: 'Invento', tasks: 'The to-do app', thoughts: 'The garden' };

export function makeSettings(kit) {
  const {
    CALLED,
    calledOf,
    WATCHABLE,
    CHAIN,
    No,
    db,
    desk,
    chains,
    styles,
    shows,
    access,
    boardFor,
    words,
    artifact,
    newPane,
    madePane,
    clip,
  } = kit;
  const SETTINGS = [
    'frame',
    'what',
    'limit',
    'repo',
    'rounds',
    'ways',
    'question',
    'by',
    'every',
    'daily',
    'tz',
    'watch',
    'look',
    'lang',
    'on',
    'busy',
    'arrange',
  ];
  /** A chain card's settings, as the board keeps them. ask: its prompt. Whatever isn't given isn't in the answer. */
  function settingsOf(app, a, was = {}, ask = '', shut = false, cables = []) {
    const s = {},
      only = (k, apps, ok, why) => {
        if (a[k] === undefined) return;
        if (!apps.includes(app)) throw new No(`${k} isn’t for this kind of card.`);
        if (!ok(a[k])) throw new No(`${k} ${why}`);
        s[k] = a[k];
      };
    only(
      'rounds',
      ['loop'],
      (v) => Number.isInteger(v) && v >= 1 && v <= MAX_ROUNDS,
      `is a whole number from 1 to ${MAX_ROUNDS}.`,
    );
    only(
      'ways',
      ['route'],
      (v) =>
        Array.isArray(v) &&
        v.length >= 1 &&
        v.length <= MAX_WAYS &&
        v.every((w) => typeof w === 'string' && w.trim() && w.length <= 200),
      `is a list of 1 to ${MAX_WAYS} texts.`,
    );
    only(
      'question',
      ['route'],
      (v) => typeof v === 'string' && v.length <= MAX_QUESTION,
      `is a text of at most ${MAX_QUESTION} characters.`,
    );
    only('by', ['route'], (v) => ['ai', 'claude', 'words', 'model'].includes(v), 'is words, ai or model.');
    if (s.by === 'ai') s.by = 'claude'; // the board's own word for it, from when only Claude could
    only('every', ['timer'], (v) => Number.isInteger(v) && v >= 5 && v <= 1440, 'is minutes, from 5 to 1440.');
    only('daily', ['timer'], (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v), 'is a time like "08:00".');
    if (s.daily && !a.tz) throw new No('tz is needed with daily: Fran’s time zone, like "America/New_York".');
    only(
      'tz',
      ['timer'],
      (v) => {
        try {
          return typeof v === 'string' && !!new Intl.DateTimeFormat('en', { timeZone: v });
        } catch {
          return false;
        }
      },
      'is a time zone like "America/New_York".',
    );
    only('outputs', ['ai'], () => true, '');
    if (s.outputs) {
      const { blocks, error } = outputsAsked(s.outputs, was);
      if (error) throw new No(`outputs ${error}`);
      if (outputsLost(was, { blocks }, cables))
        throw new No('Unplug the cords of the outputs that go or change first.');
      delete s.outputs;
      s.blocks = blocks;
    }
    only('watch', ['arrival'], (v) => WATCHABLE.includes(v), `is one of: ${WATCHABLE.join(', ')}.`);
    only('look', ['spot'], (v) => /^[a-z][a-z ]{1,29}$/.test(v), 'is an everyday object, in lowercase, like "cup".');
    only('lang', ['listen'], (v) => /^[a-z]{2}-[A-Z]{2}$/.test(v), 'is a language like "en-US".');
    only('on', ['timer', 'arrival', 'spot', 'listen', 'hook'], (v) => typeof v === 'boolean', 'is true or false.');
    only('shape', ['paint'], (v) => ['square', 'wide', 'tall'].includes(v), 'is square, wide or tall.');
    if (s.shape) {
      s.frame = s.shape === 'square' ? undefined : s.shape;
      delete s.shape;
    }
    only(
      'counts',
      ['usage'],
      (v) => typeof v === 'string' && Object.hasOwn(METERS, v),
      `is one of: ${Object.keys(METERS).join(', ')}.`,
    );
    if (s.counts) {
      s.what = s.counts;
      delete s.counts;
    }
    only('limit', ['usage'], (v) => Number.isFinite(v) && v > 0 && v <= 1e9, 'is a number above 0.');
    only('all_boards', ['usage'], (v) => typeof v === 'boolean', 'is true or false.');
    if (s.all_boards !== undefined) {
      s.of = s.all_boards ? 'all' : undefined;
      delete s.all_boards;
    }
    only(
      'repo',
      ['repo', 'source'],
      (v) => typeof v === 'string' && /^[\w-]{1,39}\/[\w.-]{1,100}$/.test(v),
      'is a GitHub repo, like "owner/name".',
    );
    // Each kind of Source card has one setting, and not another's.
    if (app === 'source') {
      const its = { web: 'page', search: 'words' }[was.from] || 'repo',
        wrong = ['repo', 'page', 'words'].find((k) => k !== its && a[k] !== undefined);
      if (wrong) throw new No(`This kind of card has ${its}, not ${wrong}.`);
    }
    only('page', ['source'], (v) => !!pageIn(v), 'is the https address of a public page.');
    if (s.page !== undefined) {
      s.url = pageIn(s.page);
      delete s.page;
    }
    only('words', ['source'], (v) => !!wordsIn(v), 'is what to search the web for, 200 characters at most.');
    if (s.words !== undefined) s.words = wordsIn(s.words);
    only('call', ['api'], () => true, '');
    if (s.call) {
      const { set, why } = callFrom(s.call, was);
      if (why) throw new No(why);
      delete s.call;
      Object.assign(s, set);
    }
    for (const [k, from] of [
      ['fields', () => fieldsFrom(a.fields, was, ask)],
      ['arrange', () => arrangeFrom(a.arrange, app, was)],
    ]) {
      only(k, ['ai', 'paint'], () => true, '');
      if (!(k in s)) continue;
      const got = from();
      if (got.why) throw new No(shut && k === 'fields' ? UNREAD_FIELDS : got.why);
      s[k] = got[k];
    }
    only(
      'busy',
      STARTERS,
      (v) => ['queue', 'skip', 'replace', 'beside'].includes(v),
      'is queue, skip, replace or beside.',
    );
    return s;
  }
  /** Quietly: the board's change that follows is the version that holds it, with the card waiting for Start. */
  function savePrompt(e, id, prompt) {
    if (typeof prompt !== 'string' || !prompt.trim())
      throw new No('prompt is needed for a Semantic or a Picture card: what the AI should do or make.');
    const live = access()?.live?.prompt(e, id, prompt.trim());
    if (live) throw new No(live.error, '', live.want);
    const r = chains().save(e, id, { ask: prompt.trim() }, { quiet: true });
    if (r.status !== 200) throw new No(`prompt: ${r.error}`);
  }
  /** Do all of this or, when any of it can't be done, none. */
  function whole(fn) {
    kit.filled.clear();
    db.exec('SAVEPOINT agent');
    try {
      const r = fn();
      db.exec('RELEASE agent');
      access()?.saved(true);
      return r;
    } catch (err) {
      db.exec('ROLLBACK TO agent; RELEASE agent');
      access()?.saved(false);
      throw err;
    }
  }
  /** The board that a Chain card holds, for a card on the board `on`. */
  function held(e, want, on) {
    if (typeof want !== 'string' || !want.trim())
      throw new No('holds is needed: the name or id of the board that this card holds.');
    const b = boardFor(e, want);
    if (desk.isLocked(e, b.id)) throw new No(`${desk.shutTo(e, b.id)} So it can’t be a card.`);
    if (on && goesRound(desk.list(e), on, b.id)) throw new No('A board can’t be a card inside itself.');
    return { board: b.id, title: b.name };
  }
  /** The pane for a card an agent asks for. Its prompt is saved here too, so call it inside whole(). */
  function paneFor(e, a, on = '') {
    const kind = String(a.kind ?? (a.artifact ? 'artifact' : ''));
    if (kind === 'board')
      throw new No(
        'A board can’t be added as a card any more. Put the cards on this board and stack them with board_stack.',
      );
    const app = madeWeb(kind)
      ? 'source'
      : Object.hasOwn(CALLED, kind)
        ? CALLED[kind]
        : Object.values(CALLED).includes(kind)
          ? ''
          : kind;
    if (Object.hasOwn(NOT_FOR_AGENTS, app) || Object.hasOwn(NOT_FOR_AGENTS, kindNamed(kind))) {
      const its = Object.hasOwn(NOT_FOR_AGENTS, app) ? app : kindNamed(kind),
        want = Object.hasOwn(PLACED, its) && on && !a.cords?.length && { rule: 'place', board: on, kind: its };
      if (want && access()?.use(e, a.conn, want))
        return newPane(its, isDeskCard({ app: its }) ? { wait: true } : {}, a, PLACED[its].size);
      throw new No(`Only Fran adds that card, on the desk: ${NOT_FOR_AGENTS[its]}.`, '', want || null);
    }
    if (!Object.hasOwn(KINDS, app)) throw new No(`kind is one of: ${Object.keys(KINDS).map(calledOf).join(', ')}.`);
    const { set, why } = setsOf(app, a.settings);
    if (why) throw new No(why);
    if (app !== 'style')
      for (const k of STYLE_PARTS)
        if (k !== 'look' && a[k] !== undefined) throw new No(`${k} is only for a Style card.`);
    if (app === 'made') return madePane(artifact(e, a.artifact), a);
    if (app === 'style') return stylePane(e, a);
    if (CHAIN(app)) {
      if (!chains()) throw new No('Chains aren’t set up on this desk.');
      const from = FROM[madeWeb(kind)] || 'github';
      const title = ['ai', 'paint', 'loop'].includes(app)
        ? words(a.title, 'title', 60) ||
          (app !== 'loop' &&
            String(a.prompt ?? '')
              .trim()
              .split('\n')[0]
              .slice(0, 48))
        : '';
      const pane = newPane(
        app,
        {
          ...(app === 'timer' && !a.daily ? { every: 60 } : {}),
          ...(app === 'route' && !a.ways ? { ways: [''] } : {}),
          ...(app === 'spot' ? { look: 'person' } : {}),
          ...(app === 'source' ? { from } : {}),
          ...settingsOf(app, a, { from }, String(a.prompt ?? '')),
          ...(app === 'chain' ? held(e, a.holds, on) : {}),
          ...(title ? { title } : {}),
          wait: true,
        },
        a,
      );
      if (['ai', 'paint'].includes(app)) savePrompt(e, pane.id, a.prompt);
      return pane;
    }
    if (app === 'shot') {
      const pane = newPane(app, {}, a),
        r = clip(e, pane.id, a, true);
      return { ...pane, ...(r.title ? { title: r.title } : {}) };
    }
    // Off until Fran turns it on: a Usage card that's on starts things by itself.
    const extra = ['usage', 'repo'].includes(app) ? settingsOf(app, a) : set;
    if (app === 'sample' && set.shape) extra.title = DRUMS[set.shape];
    if (app === 'usage') {
      extra.what ??= 'cost';
      extra.limit ??= METERS[extra.what].limit;
    }
    if (app === 'note') {
      extra.piece = String(a.note ?? '').replace(/^pieces:note:/, '');
      if (!/^[A-Za-z0-9]{4,64}$/.test(extra.piece))
        throw new No('note is needed: the id of one of Fran’s notes, from pieces_search or pieces_write_note.');
      if (unread(desk, e).notes.has(extra.piece)) throw new No(UNREAD);
    }
    if (Object.hasOwn(HERS, app)) {
      if (!shows(e, app)) throw new No(`${HERS[app]} isn’t set up on this desk.`);
      if (!['tasks', 'thoughts'].includes(app)) extra.from = 'invento';
    }
    if (app === 'filter') {
      if (!Object.hasOwn(FILTERS, a.filter ?? ''))
        throw new No(`filter is one of: ${Object.keys(FILTERS).join(', ')}.`);
      extra.filter = { kind: a.filter, amount: Number.isFinite(a.amount) ? a.amount : (FILTERS[a.filter].start ?? 0) };
    }
    if (['slider', 'wave', 'mic'].includes(app) && Number.isFinite(a.amount)) extra.value ??= a.amount;
    return newPane(app, extra, a);
  }
  /** A Style card with its words. They're kept beside the board (styles.js), so call it inside whole(). */
  function stylePane(e, a) {
    if (!styles()) throw new No('Style cards aren’t set up on this desk.');
    const words = Object.fromEntries(STYLE_PARTS.filter((k) => a[k] !== undefined).map((k) => [k, a[k]])),
      title = titled(typeof a.look === 'string' ? a.look : ''),
      pane = newPane('style', title ? { title } : {}, a);
    for (const [k, v] of Object.entries(words))
      if (typeof v !== 'string' || v.length > STYLE_MOST[k])
        throw new No(`${k} is a text of up to ${STYLE_MOST[k]} characters.`);
    const r = styles().save(e, pane.id, words, { here: false });
    if (r.status !== 200) throw new No(r.error);
    return pane;
  }

  return { SETTINGS, settingsOf, savePrompt, whole, held, paneFor };
}
