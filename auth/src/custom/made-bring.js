import { KINDS } from './kinds.js';
import { PAGES } from '../system/docs.js';
import { unread, UNREAD } from '../boards/unread.js';
import { kindOf, hostsIn, unfenced, Trouble } from './bring.js';
import { makeBeginning } from './beginning.js';
import { makeOwn } from './own.js';
import { makeJoining } from './joining.js';
// Custom cards that come from elsewhere: pasted code, a link, an example, a card kept from a closed board.

export function makeBringing(kit) {
  const {
    db,
    bad,
    No,
    desk,
    bring,
    q,
    who,
    sizeOf,
    about,
    list,
    get,
    pageOf,
    placed,
    codeOf,
    sideOf,
    fitting,
    hostsOf,
    strangeCode,
    hold,
    barred,
    tool,
    use,
  } = kit;
  const { came, cameWith, beginning } = makeBeginning({ db, who });
  /** A card to test (tryout.js), from an artifact as it is or with other code or ports, which aren't saved: its page, ports and usual
   *  size, or { message } saying why not. Nothing that a card saved or was given goes with it. pin: a text of kept-pin.js, for a test that's kept
   *  with the card. Those run for Fran too, so a card that's closed to agents has them, and who hears of them is kept-tests.js's to say. */
  async function sample(email, args, pin = '') {
    const e = who(email);
    try {
      const a = args.artifact === undefined ? null : get(e, String(args.artifact));
      if (args.artifact !== undefined && !a) throw new No('There’s no artifact by that id. artifact_list has them.');
      if (a && !pin && unread(desk, e).artifacts.has(a.id)) throw new No(UNREAD);
      if (!a && args.code === undefined) throw new No('Give an artifact’s id, or code to test before you save it.');
      const code = args.code === undefined ? a.code : unfenced(codeOf(args.code));
      if (a?.held || (a ? barred(e, a.id, code) : strangeCode(e, code)))
        throw new No(
          'This code came from someone else, in a file or a link, so it runs only once Fran lets it, on its card.',
        );
      const ports = fitting({
        in: args.inlets === undefined ? (a?.ports.in ?? []) : sideOf(args.inlets, 'in'),
        out: args.outlets === undefined ? (a?.ports.out ?? []) : sideOf(args.outlets, 'out'),
      });
      const hosts = args.hosts === undefined ? (a?.hosts ?? hostsIn(code)) : hostsOf(args.hosts),
        p = a && placed(e, a.id)[0]?.pane;
      const more = args.code === undefined ? null : await bring.prepare(code, { keep: false });
      return {
        name: a?.name || 'A new card',
        code,
        kind: kindOf(code),
        ports,
        hosts,
        page: await pageOf(code, pin || true, more),
        given: !!a?.given,
        w: p?.w ?? a?.size?.[0] ?? KINDS.made[0],
        h: p?.h ?? a?.size?.[1] ?? KINDS.made[1],
      };
    } catch (err) {
      if (err instanceof No || err instanceof Trouble) return { message: err.message };
      throw err;
    }
  }
  /** An artifact that came in a file with someone else's board, held until they let it run. check(code) goes first: it throws
   *  Trouble when the code could never run here, and gets nothing from the web. */
  function takeIn(email, a) {
    const r = tool(email, 'artifact_make', { ...a, place: false, author: 'file', conn: '' });
    if (r.status === 200) hold(who(email), r.artifact, 1);
    return r;
  }
  /** How many characters of code each person has here, drafts too, without those that skip(email) names: [{ email, size }]. */
  const sizes = (skip = () => false) =>
    q.whose
      .all()
      .filter((r) => !skip(r.email))
      .map(({ email }) => ({ email, size: sizeOf(email) }));
  /** The artifacts from files that are on none of this person's boards any more: [{ id, name, size }]. An older version of a board, or Undo, may still name them. */
  function unplaced(email) {
    const e = who(email),
      on = new Set(desk.all(e).flatMap((b) => b.layout.panes.map((p) => p.made).filter(Boolean)));
    return q.all
      .all(e)
      .filter((r) => r.given && !on.has(r.id) && !desk.locks.made(e, r.id))
      .map(({ id, name }) => ({ id, name, size: q.sizeOf.get(e, id).n || 0 }));
  }
  /** The artifact for a card from the library (library.js): the one it was saved from (was) or another with the same code when
   *  there is one, or else a new one, which came here how (beginning.js). Code that came in a file and was never let run is held again. */
  async function bringBack(email, was, c, how = '', name = '') {
    const e = who(email),
      same = (a) => a && a.code === c.code && JSON.stringify([a.hosts, a.ports]) === JSON.stringify([c.hosts, c.ports]);
    let id = [was, ...list(e).map((a) => a.id)].find((x) => same(get(e, x)));
    if (!id) {
      const a = {
        name: c.name,
        about: c.about,
        code: c.code,
        hosts: c.hosts,
        inlets: c.ports.in,
        outlets: c.ports.out,
        ...c.dress,
        place: false,
      };
      let r;
      try {
        if (c.held) bring.check(c.code);
        r = c.held ? takeIn(e, a) : await use(e, 'artifact_make', a, 'you');
      } catch (err) {
        if (err instanceof Trouble) return bad(err.message);
        throw err;
      }
      if (r.status !== 200) return bad(r.message);
      id = r.artifact;
      came(e, id, how, name);
      if (c.given) q.give.run(c.linked ? 2 : 1, e, id);
      if (c.howto) q.howto.run(c.howto, c.howtoBy, e, id);
    }
    return { status: 200, made: about(q.get.get(e, id)) };
  }
  /** Fran pasted an artifact on the desk: make it, without a card yet. */
  async function paste(email, code, name) {
    const text = typeof code === 'string' ? unfenced(code) : '';
    const called =
      String(name || '').trim() ||
      /<title[^>]*>([^<]+)/i.exec(text)?.[1].trim() ||
      /export\s+default\s+(?:async\s+)?function\s+([A-Z]\w*)/.exec(text)?.[1].replace(/([a-z])([A-Z])/g, '$1 $2') ||
      'Pasted artifact';
    const r = await use(email, 'artifact_make', { name: called, code: text, place: false }, 'you');
    if (r.status === 200) came(email, r.artifact, 'pasted');
    return r.status === 200
      ? { status: 200, made: about(q.get.get(who(email), r.artifact)) }
      : { status: r.status, error: r.message };
  }
  /** Code out of a link (desk/shared/links.js). name null: whether it's known, which is when one of their own artifacts has this very code now, and it came neither
   *  from a file nor from a link. Otherwise bring it in: the one that's known, or a new one, held as a stranger's until they let it run. */
  function takeLinked(email, code, name = null) {
    const e = who(email),
      mine = list(e).find((a) => !a.given && !a.held && get(e, a.id)?.code === code);
    if (name === null) return { status: 200, known: mine ? mine.name : null };
    if (mine) return { status: 200, made: about(q.get.get(e, mine.id)) };
    try {
      bring.check(code);
    } catch (err) {
      if (err instanceof Trouble) return bad(err.message);
      throw err;
    }
    const r = takeIn(e, { name: String(name).replace(/\s+/g, ' ').trim().slice(0, 60) || 'Card from a link', code });
    if (r.status !== 200) return bad(r.message);
    q.give.run(2, e, r.artifact);
    return { status: 200, made: about(q.get.get(e, r.artifact)) };
  }
  /** One of the cards in the docs, made as it is there, without a card yet. n: which of that page's. */
  async function example(email, page, n) {
    const x = PAGES.find((p) => p.id === page)?.examples[n];
    if (!x) return { status: 404, error: 'That example is gone. Reload the page.' };
    const r = await use(email, 'artifact_make', { ...x, place: false }, 'you');
    if (r.status === 200) came(email, r.artifact, 'docs');
    return r.status === 200
      ? { status: 200, made: about(q.get.get(who(email), r.artifact)), width: x.width, height: x.height }
      : { status: r.status, error: r.message };
  }

  const mine = makeOwn({ ...kit, came, row: (e, id) => q.get.get(e, id) }),
    own = { ...mine, ...makeJoining({ ...kit, own: mine }) };
  return { own, sample, takeIn, sizes, unplaced, bringBack, paste, takeLinked, example, cameWith, beginning };
}
