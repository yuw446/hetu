import { ownId } from '../boards/nest.js';
import { bring } from './made-saved.js';
import { whyOf } from './why.js';
import { MB, MOST_ROOM, NAMES, SAVES, fullness, inMb } from './room.js';
// The room a custom card asks for (hetu.room), and what it keeps there (hetu.store). The server keeps it: src/custom/made-room.js.

export const ROOM = 'storage'; // stands where a site's name does among what a card asks for (made-needs.js)
const MAX_WAITING = 500; // things a card may have on their way to its room

export function makeRoomFor(kit) {
  const { call, settled, waitsSoon, UNSAVED, p, v } = kit;
  const at = `/cards/${ownId(p.id)}/room`;
  Object.assign(v, { room: { most: 0, used: 0, n: 0, at: 0 }, wants: 0, asksRoom: [], stores: 0 });
  let last = Promise.resolve();
  const take = (r) => {
    if (Number.isFinite(r?.most)) v.room = { most: r.most, used: r.used, n: r.n, at: r.at };
  };
  /** Answer what waited for them: yes once there's room enough, no once they said "not now". What it wanted stays in Access, where they can still allow it. */
  v.settleRoom = () => {
    v.asksRoom = v.asksRoom.filter((x) => {
      const yes = v.room.most >= x.mb * MB;
      if (yes || v.refused.has(ROOM)) x.reply({ value: yes });
      return !yes && !v.refused.has(ROOM);
    });
  };
  /** The question, as one more of what the card needs a yes for, or null. Only its name comes from the card, never a word of its code. */
  v.roomNeed = () => {
    if (!v.wants || v.room.most >= v.wants * MB) return null;
    const mb = v.wants,
      { made } = v;
    return {
      id: `${ROOM} ${mb}`,
      host: ROOM,
      room: mb,
      key: '',
      says: `Let “${v.name}” keep up to ${mb} MB on Hetu? ${v.room.most ? `It has ${inMb(v.room.most)} MB now. ` : ''}It counts toward what you can keep here, and nothing is sent anywhere. You can take it back in Access.`,
      why: whyOf(v, ROOM),
      acts: [
        {
          label: 'Allow',
          yes: true,
          go: async () => {
            if (!(await settled())) return UNSAVED;
            const r = await call(at, 'PUT', { mb, made });
            if (!r.ok) return r.error || 'That didn’t work. Try again.';
            take(r);
            v.refused.delete(ROOM);
            v.access();
            return '';
          },
        },
      ],
      counts: true,
      fed: [],
      stamp: '',
    };
  };
  /** They take it back. What's in it stays, to read and to delete. */
  v.endRoom = async () => {
    const r = await call(at, 'DELETE');
    if (!r.ok) return r.error || 'That didn’t work. Try again.';
    take(r);
    v.access();
    waitsSoon();
    return '';
  };
  /** How much of it is used, in words. */
  v.roomSays = () => {
    const full = fullness(v.room.used, v.room.most);
    return `${inMb(v.room.used)} of ${inMb(v.room.most)} MB${full ? `, ${full}` : ''}`;
  };
  async function ask(mb, reply, port) {
    if (!Number.isInteger(mb) || mb < 1 || mb > MOST_ROOM)
      return reply({ error: `hetu.room: ask for 1 to ${MOST_ROOM} megabytes, a whole number.` });
    if (v.room.most < mb * MB) take(await call(at)); // it may have been allowed on another page
    if (v.port !== port) return;
    if (v.room.most >= mb * MB || v.trial || v.refused.has(ROOM)) return reply({ value: v.room.most >= mb * MB });
    if (v.asksRoom.length >= 20) return reply({ error: 'hetu.room: it’s being asked already. Wait for the answer.' });
    v.asksRoom.push({ mb, reply });
    v.wants = Math.max(v.wants, mb);
    // Its sites and keys are still being looked up: it's asked with them.
    if (v.loaded || !v.hosts.length) v.access();
  }
  async function act(m) {
    const name = typeof m.name === 'string' ? m.name : '';
    if (m.do !== 'list' && (!name || name.length > NAMES))
      return { error: `hetu.store: a piece’s name is 1 to ${NAMES} characters.` };
    const one = `${at}/piece?name=${encodeURIComponent(name)}`,
      no = (r) => ({ error: r.error || 'That didn’t work. Try again in a moment.' });
    if (m.do === 'get') {
      const r = await call(one);
      return r.ok ? { value: r.value } : no(r);
    }
    if (m.do === 'list') {
      const r = await call(at);
      take(r);
      return r.ok ? { value: { used: r.used, most: r.most, pieces: r.pieces } } : no(r);
    }
    if (v.trial) return { error: 'A card can keep things in its room once its code is saved.' };
    if (m.do === 'delete') {
      const r = await call(one, 'DELETE');
      take(r);
      return r.ok ? { value: true } : no(r);
    }
    if (m.do !== 'set' || typeof m.value !== 'string' || m.value.length > SAVES)
      return { error: 'hetu.store: that can’t be kept.' };
    if (!v.room.most) return { error: 'hetu.store: this card has no room yet. Ask for it first: await hetu.room(5).' };
    const r = await bring(call, p.id, { piece: { name, value: m.value } });
    take(r);
    return r.ok ? { value: true } : no(r);
  }
  /** What the card's code asks: { n, do: 'ask', 'set', 'get', 'delete' or 'list', … }. One thing after the other, so a piece it just kept is there when it asks for it. */
  function store(m) {
    const { port } = v,
      n = Number(m.n),
      reply = (x) => {
        if (v.port === port) port?.postMessage({ reply: { n, ...x } });
      };
    if (m.do === 'ask') return void ask(m.mb, reply, port);
    if (v.stores >= MAX_WAITING)
      return reply({ error: `hetu.store: ${MAX_WAITING} things are waiting already. Wait for those first.` });
    v.stores++;
    last = last
      .then(() => (v.port === port ? act(m) : {}))
      .then(reply, () => reply({ error: 'You seem to be offline.' }))
      .finally(() => v.stores--);
  }
  return { store, took: take };
}
