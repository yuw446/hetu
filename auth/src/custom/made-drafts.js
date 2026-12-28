import { isEmpty } from '../agents/new-card.js';
import { kindOf, Trouble } from './bring.js';
import { makeTake } from './made-take.js';
import { clash } from '../../desk/cords/patch.js';
// An artifact's code being changed: the draft, trying it, saving it, and what an agent suggests.

export function makeDrafts(kit) {
  const {
    MAX_CODE,
    bad,
    No,
    db,
    desk,
    now,
    copyRows,
    fetches,
    bring,
    q,
    who,
    tally,
    most,
    crowded,
    get,
    pageOf,
    closed,
    placed,
    shutAway,
    barred,
    change,
    reaches,
    use,
  } = kit;
  // ---------- the code editor on the desk (desk/custom/editor.js), and what an agent may do meanwhile ----------
  const AWAY = 90_000; // ms without a sign of an open editor before it counts as closed
  /** The rev for a draft that begins anew with artifact a's own code. It stands for one text: the same one keeps it, so a second window that only opens the editor changes nothing for the first.
   *  Another gets one that no draft had, also when the last was deleted since: a window that still has an old rev can never take it for its own. */
  let lastRev = 0;
  const nextRev = (d) => (lastRev = Math.max(lastRev + 1, (d?.rev || 0) + 1, now())); // the clock, for after a restart
  const revFor = (d, a) => (d && d.code === a.code && d.base === a.version ? d.rev : nextRev(d));
  const keepDraft = (d) => {
    q.saveDraft.run(
      d.email,
      d.id,
      d.code,
      d.base,
      d.base_code,
      d.rev,
      d.seen_at,
      d.more,
      d.problem,
      d.read,
      d.offer,
      d.hands || '[]',
      d.mixed || '[]',
    );
    tally.delete(d.email);
  };
  /** What's mixed into a draft, with these too. The page's own list is only added to, never believed to be all of it. */
  function mixing(d, more) {
    const all = [
      ...new Set([
        ...JSON.parse(d.mixed || '[]'),
        ...more.map((x) =>
          (Number.isSafeInteger(x) && x > 0) || (typeof x === 'string' && /^[0-9a-f]{1,16}$/.test(x)) ? x : '?',
        ),
      ]),
    ];
    return JSON.stringify(all.length > 100 ? ['?'] : all);
  }
  /** The code being edited, or null when the editor is closed with nothing unsaved in it. */
  function editing(e, a) {
    const d = q.draft.get(e, a.id),
      open = !!d && d.seen_at > now() - AWAY;
    return d && (open || d.offer || d.code !== d.base_code || d.more !== '{}') ? { ...d, open } : null;
  }
  /** For an agent: what Fran is writing and hasn't saved. It's noted as read, so a change made to it is compared with it. */
  function unsaved(e, a) {
    const d = editing(e, a);
    if (!d) return {};
    if (!d.open && d.code === d.base_code && d.more === '{}')
      return {
        suggestion:
          'Your last change isn’t saved yet: it waits on the card for Fran to press “Use the new version”. The code here is what runs now.',
      };
    keepDraft({ ...d, read: d.code });
    const hidden = closed(e),
      shut = placed(e, a.id)
        .map((x) => hidden.get(x.pane.id))
        .find(Boolean);
    return {
      editing: {
        open: d.open,
        ...(d.code === a.code ? {} : { unsaved_code: d.code }),
        ...(d.problem ? { problem: shut || d.problem } : {}),
        ...(d.offer ? { suggestion: 'Yours is waiting for Fran’s answer.' } : {}),
        note: 'Fran is editing this code. A change to it with artifact_update reaches Fran as a suggestion: make it to unsaved_code if there is one, or else to code.',
      },
    };
  }
  const offerOf = (d) => {
    if (!d.offer) return null;
    const { name, about: text, conn, only, look, ...o } = JSON.parse(d.offer);
    return { ...o, ...(name === undefined ? {} : { name }) };
  };
  const editState = (e, a, d) => ({
    id: a.id,
    name: a.name,
    version: a.version,
    by: a.by,
    ports: a.ports,
    draft: {
      code: d.code,
      base: d.base,
      baseCode: d.base_code,
      rev: d.rev,
      problem: d.problem,
      ports: JSON.parse(d.more).ports || null,
      mixed: JSON.parse(d.mixed || '[]'),
    },
    offer: offerOf(d),
    ...(a.code !== d.base_code ? { newer: a.code } : {}),
  });
  const HELD =
    'This code came from someone else, in a file or a link. Let it run on its card first. Until then you can read it there.';
  const OLDER =
    'This code came from someone else, in a file or a link, and you haven’t let it run. So it can’t be tried or saved here.';
  const ELSEWHERE =
    'This code loads something from the web that isn’t on this Hetu yet, and only its owner’s cards can get it.';
  /** Why someone who isn't an owner can't have a version's sockets and sites with its code, or null: as for a card from a file, and never a site. */
  function unfit(e, { ports, hosts }) {
    if (fetches(e)) return null;
    if (hosts?.length)
      return bad('That version asks a site for something, and only the cards of Hetu’s owner can.', 403);
    const no = clash(ports || { in: [], out: [] });
    return no ? bad(no) : null;
  }
  const TWO =
    'This code is being edited in another window too. Close the editor in one of them, then open it here again.';
  /** Open the editor: the code as Fran left it, or else as it's saved. */
  function edit(email, id) {
    const e = who(email),
      a = get(e, id);
    if (!a) return bad('This artifact was deleted.', 404);
    if (a.held) return bad(HELD, 403);
    let d = q.draft.get(e, a.id);
    if (!d || (d.code === d.base_code && d.more === '{}' && !d.offer))
      d = {
        email: e,
        id: a.id,
        code: a.code,
        base: a.version,
        base_code: a.code,
        rev: revFor(d, a),
        more: '{}',
        problem: '',
        read: null,
        offer: null,
      };
    const full = q.draft.get(e, a.id) ? null : crowded(e, d.code.length + d.base_code.length);
    if (full) return full;
    keepDraft({ ...d, seen_at: now() });
    return { status: 200, ...editState(e, a, d), versions: q.versions.all(e, a.id) };
  }
  /**
   * What the open editor keeps, and how it learns what's new (with an empty body). body: { rev, code } the text now; { from } a
   * version whose ports and hosts come with it; { took } an agent's offer, now in the text; { left } one turned down; { base }
   * a newer version, now joined in; { mixed } what the text holds that wasn't typed, by version or offer; { problem }; { run } get what the code loads from the web; { closed }.
   */
  async function draft(email, id, body) {
    const e = who(email),
      b = body && typeof body === 'object' ? body : {},
      a = get(e, id),
      had = a && q.draft.get(e, a.id);
    if (a?.held) return bad(HELD, 403);
    if (!had) return bad(a ? 'The editor was closed elsewhere. Open it again.' : 'This artifact was deleted.', 404);
    if (b.code !== undefined && b.rev !== had.rev) return bad(TWO, 409);
    const d = { ...had, seen_at: b.closed ? 0 : now() },
      offer = offerOf(had);
    if (b.code !== undefined) {
      if (typeof b.code !== 'string' || b.code.length > MAX_CODE)
        return bad(`A card’s code can be ${MAX_CODE} characters at most.`);
      if (b.code !== d.code) {
        d.code = b.code;
        d.problem = '';
        lastRev = Math.max(lastRev, ++d.rev);
      }
    }
    if (b.from !== undefined) {
      const v = kit.lineage().versionFrom(e, a.id, b.from); // also one of a card before it (lineage.js)
      if (!v) return bad('That version is gone.', 404);
      if (v.held && barred(e, a.id, v.code)) return bad(OLDER, 403);
      const no = unfit(e, v);
      if (no) return no;
      d.more = JSON.stringify({ ports: v.ports, hosts: v.hosts });
    }
    if (offer && b.took === offer.id) {
      const { ports, hosts, name, about: text } = JSON.parse(had.offer),
        no = unfit(e, { ports, hosts });
      if (no) return no;
      d.more = JSON.stringify({ ports, hosts, name, about: text });
    }
    if (offer && [b.took, b.left].includes(offer.id)) d.offer = null;
    const came = [b.from, b.took, b.base]
      .filter((x) => x !== undefined)
      .concat(Array.isArray(b.mixed) ? b.mixed.slice(0, 200) : []);
    if (b.base !== undefined && d.code !== a.code) came.push(d.base); // joined, so the version it began from is still in it
    if (came.length) d.mixed = mixing(d, came);
    if (b.base !== undefined) {
      if (b.base !== a.version) return bad('It was saved again elsewhere just now. Look at that first.', 409);
      d.base = a.version;
      d.base_code = a.code;
    }
    if (b.problem !== undefined) d.problem = String(b.problem).slice(0, 500);
    if (b.closed && d.code === d.base_code && d.more === '{}' && !d.offer) {
      q.dropDraft.run(e, a.id);
      tally.delete(e);
      return { status: 200 };
    }
    const long = (x) => [x.code, x.base_code, x.more, x.mixed, x.offer].reduce((n, t) => n + (t?.length || 0), 0),
      full = crowded(e, long(d) - long(had));
    if (full) return full;
    keepDraft(d);
    if (b.from !== undefined) kit.lineage().took(e, a.id, b.from, d.code);
    if (b.run && barred(e, a.id, d.code)) return bad(OLDER, 403);
    if (b.run)
      try {
        if (fetches(e)) await bring.prepare(d.code);
        else if (!bring.ready(d.code)) return bad(ELSEWHERE, 403);
      } catch (err) {
        if (!(err instanceof Trouble)) throw err;
        return bad(err.message);
      }
    return {
      status: 200,
      ...editState(e, a, d),
      draft: { ...editState(e, a, d).draft, code: undefined, baseCode: undefined },
      kind: kindOf(d.code),
    };
  }
  /** Forget what isn't saved. rev: what the window that asks has. When another wrote since, that stays. */
  function dropDraft(email, id, rev) {
    if (rev !== undefined && (q.draft.get(who(email), String(id))?.rev ?? rev) !== rev) return bad(TWO, 409);
    q.dropDraft.run(who(email), String(id));
    tally.delete(who(email));
    return edit(email, id);
  }
  /** Forget an older version that was only looked at: n, put in as rev. Not when the text is another by now, as when it's being written in another window, and not when an agent's
   *  change waits with it (waits). */
  function dropLook(email, id, rev, n) {
    const e = who(email),
      d = q.draft.get(e, String(id)),
      v = d && kit.lineage().versionFrom(e, d.id, n);
    if (!v || d.rev !== rev || d.code !== v.code || d.offer)
      return { ...bad('Something else is kept here by now.', 409), ...(d?.offer ? { waits: true } : {}) };
    return dropDraft(e, d.id);
  }
  /** Save the text as a new version, unless the code was changed elsewhere since: then the editor shows that change first. Answers as edit does, with was: { base, mixed }, what the saved text was made of. */
  async function save(email, id, body) {
    const e = who(email),
      held = desk.locks.made(e, String(id)); // before anything is kept, since the page sends the same again after a check
    if (held) return held;
    const noted = await draft(email, id, { rev: body?.rev, code: body?.code, mixed: body?.mixed, run: true });
    if (noted.status !== 200) return noted;
    const a = get(e, id),
      d = a && q.draft.get(e, a.id);
    // Getting what the code loads took a while, and this is what it was got for.
    if (!d || d.rev !== noted.draft.rev)
      return bad(
        a ? 'This code changed while it was being saved. Look at it, then save again.' : 'This artifact was deleted.',
        a ? 409 : 404,
      );
    const more = JSON.parse(d.more);
    if (!d.code.trim()) return bad('There’s no code to save.');
    if (a.code !== d.base_code)
      return {
        status: 409,
        error: 'This code was saved elsewhere in the meantime.',
        newer: a.code,
        version: a.version,
      };
    const same = d.code === a.code && d.more === '{}';
    const full = same
      ? null
      : unfit(e, { ports: more.ports, hosts: more.hosts }) ||
        crowded(
          e,
          d.code.length +
            (d.code.length - d.base_code.length) -
            (q.oldSize.get(e, a.id, a.version + 1 - most(e)).n || 0),
        );
    if (full) return full;
    if (!same)
      try {
        change(
          e,
          a,
          {
            name: more.name ?? a.name,
            about: more.about ?? a.about,
            code: d.code,
            ports: more.ports || a.ports,
            hosts: more.hosts || a.hosts,
          },
          'you',
        );
        kit.lineage().saved(e, a.id, get(e, id).version, d.hands);
      } catch (err) {
        if (err instanceof No) return bad(err.message, 409);
        throw err;
      }
    const now_ = get(e, id);
    keepDraft({
      ...d,
      base: now_.version,
      base_code: now_.code,
      more: '{}',
      problem: '',
      hands: d.offer ? JSON.stringify([JSON.parse(d.offer).conn || '']) : '[]',
      mixed: '[]',
    });
    return { ...edit(email, id), was: { base: d.base, mixed: JSON.parse(d.mixed || '[]') } };
  }
  /** The page of code that isn't saved, for the card it's tried in. */
  const draftPage = async (email, id) => {
    const a = get(email, id),
      d = a && !a.held && q.draft.get(who(email), a.id);
    if (!d || barred(d.email, d.id, d.code)) return null;
    try {
      if (!fetches(d.email) && !bring.ready(d.code)) return null;
    } catch (err) {
      if (err instanceof Trouble) return null;
      throw err;
    }
    return pageOf(d.code);
  };
  /** What it says on the card before Fran takes a change: what the code could reach, and what's different about its ports and sites. */
  function saysOf(reach, a, o) {
    const names = (x) => [...x.in.map((p) => `in ${p.name}`), ...x.out.map((p) => `out ${p.name}`)],
      now_ = names(o.ports),
      lost = names(a.ports)
        .filter((n) => !now_.includes(n))
        .map((n) => `“${n.slice(n.indexOf(' ') + 1)}”`),
      sites = o.hosts.filter((h) => !a.hosts.includes(h)),
      more = now_.filter((n) => !names(a.ports).includes(n)).map((n) => `“${n.slice(n.indexOf(' ') + 1)}”`);
    const cards = [...(reach?.rows.values() || [])].map((x) => `“${x.title}” on ${x.board}`);
    return [
      cards.length ? `It can change the rows in ${cards.join(', ')}. A copy of them is kept first.` : '',
      reach?.item ? 'It can see the items from Invento that its cards stand for.' : '',
      more.length ? `It has ${more.length === 1 ? 'a new socket' : 'new sockets'}, ${more.join(', ')}.` : '',
      lost.length && !isEmpty(a.code) ? `Cords at ${lost.join(', ')} come out.` : '',
      sites.length ? `It wants to ask ${sites.join(', ')}, which you allow by itself.` : '',
    ].filter(Boolean);
  }
  /** What isn't chosen beforehand when several are taken at once (desk/custom/updates.js): a new site, or cords that come out. */
  function mindOf(a, o) {
    if (o.hosts.some((h) => !a.hosts.includes(h))) return 'site';
    const lost = ['in', 'out'].some((way) => a.ports[way].some((p) => !o.ports[way].some((x) => x.name === p.name)));
    return lost && !isEmpty(a.code) ? 'cords' : '';
  }
  /** Why a change can't be taken whole on the card, or '' if it can: then the editor shows it. */
  const movedOn = (e, a, d) => {
    const from = get(e, a.id, d.base),
      of = (v) => JSON.stringify([v.code, v.ports, v.hosts]);
    return a.code !== d.base_code || !from || of(from) !== of(a);
  }; // a new name alone doesn't count
  const notWhole = (e, a, d, o, reach, beside = false) =>
    a.held
      ? HELD
      : o.joins && !beside
        ? 'It joins Hetu’s changes with yours. Look at it beside Hetu’s card first.'
        : d.seen_at > now() - AWAY
          ? 'Its code is open in the editor. Take the change there.'
          : d.code !== d.base_code || d.more !== '{}'
            ? 'You have changes to this code that aren’t saved. Look at both in the editor.'
            : movedOn(e, a, d) || o.base !== a.code
              ? 'This code was saved again since. Look at the change in the editor.'
              : reach?.lamps
                ? 'It leads to real lamps. Look at the change in the editor.'
                : barred(e, a.id, o.code)
                  ? OLDER
                  : '';
  /** The changes of agents that wait for Fran: [{ id, offer, reach, says, mind, whole, open }]. mind: as mindOf has it. whole: a press on the card can take it. open: its code is open in the editor. joins: an agent's join with Hetu's own card (join-agent.js), and why: what keeps the window from taking it, or ''. */
  const offered = (email) => {
    const e = who(email);
    return q.offered.all(e).flatMap(({ id }) => {
      const a = get(e, id),
        d = a && q.draft.get(e, id);
      if (!d?.offer) return [];
      const o = JSON.parse(d.offer),
        reach = reaches(e, id);
      return [
        {
          id,
          offer: o.id,
          reach: reach?.sum || '',
          says: saysOf(reach, a, o),
          mind: mindOf(a, o),
          whole: !notWhole(e, a, d, o, reach),
          open: d.seen_at > now() - AWAY,
          ...(o.joins ? { joins: true, why: notWhole(e, a, d, o, reach, true) } : {}),
        },
      ];
    });
  };
  const takes = makeTake({ db, desk, q, who, get, reaches, shutAway, notWhole, bring, copyRows, change, No, bad });
  /** Fran turns a change down, on the card. */
  function leaveOffer(email, id, body) {
    const e = who(email),
      d = q.draft.get(e, String(id));
    if (!d?.offer || JSON.parse(d.offer).id !== body?.offer)
      return bad(
        d?.offer ? 'Claude changed it again. Look at it once more.' : 'That change isn’t waiting any more.',
        409,
      );
    if (d.code === d.base_code && d.more === '{}' && !(d.seen_at > now() - AWAY)) q.dropDraft.run(e, d.id);
    else keepDraft({ ...d, offer: null });
    return { status: 200 };
  }
  /** The change that waits on an artifact: { id, conn, code, ports, hosts, name, about }, or null. only: 'tests' when it waits for nothing else (kept-tests.js). */
  const waitsOn = (email, id) => {
    const d = q.draft.get(who(email), String(id));
    if (!d?.offer) return null;
    const { id: offer, conn, code, ports, hosts, name, about, only, joins } = JSON.parse(d.offer);
    return { id: offer, conn, code, ports, hosts, name, about, ...(only ? { only } : {}), ...(joins ? { joins } : {}) };
  };
  /** An agent's change that waits for Fran whatever it does, from a card's own chat (agent.js). Answers as artifact_update does, with offer: its id. joins: marks a join (join-agent.js). */
  async function suggest(email, a, conn, joins = '') {
    const r = await use(email, 'artifact_update', { ...a, only_suggest: true }, 'claude', conn);
    if (r.status === 200 && joins) {
      const d = q.draft.get(who(email), r.artifact);
      keepDraft({ ...d, offer: JSON.stringify({ ...JSON.parse(d.offer), joins }) }); // before anybody can ask for it
    }
    return r.status === 200 ? { ...r, offer: waitsOn(email, r.artifact)?.id || '' } : r;
  }

  return {
    revFor,
    keepDraft,
    editing,
    unsaved,
    HELD,
    OLDER,
    unfit,
    edit,
    draft,
    dropDraft,
    dropLook,
    save,
    draftPage,
    offered,
    takes,
    leaveOffer,
    waitsOn,
    suggest,
  };
}
