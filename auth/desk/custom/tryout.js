// An agent tests a card before Fran gets it (artifact_test; the server's part is src/custom/tryout.js). A copy of it runs here out of
// sight, in the same sealed frame as any custom card, and is plugged into nothing: what goes in is what the agent wrote, what comes
// out goes back to the agent and nowhere else. It gets no key, nothing a card saved, and saves nothing.
//
// Several cards of a board can be tested together: a copy of each, beginning with what that card saved there, and the cords between them
// (tryout-wires.js). Then what the desk holds does go in, so that's only for a browser that seals cards, and the yes below doesn't count for it.

import { tellHow } from './tryout-told.js';
import { makeCopy } from './tryout-card.js';
import { named } from './tryout-gave.js';
import { makeWires } from './tryout-wires.js';

const SETTLE = 250,
  FLOWS = 600, // ms after a step for what goes from card to card
  ALL = 24_000,
  ASK_FOR = 5 * 60_000,
  NOT_NOW = 10 * 60_000;
const MAX_PICTURES = 3;
const wait = (ms) => new Promise((go) => setTimeout(go, ms));

/**
 * page: { api, sealed(), heal(): start the custom cards that stopped answering, dress(): the colours of the open board, scheme(): the theme they chose }.
 * bar: where a browser that can't seal a card, and could be stopped by one, asks first.
 */
export function makeTryouts({ el, fill, icon }, page) {
  const bar = el('div', { class: 'tour', hidden: true, role: 'region', 'aria-label': 'Testing a card' });
  const yes = new Set(); // the agents they let test here, until the page is left
  const no = new Map(); // and those they didn't: when
  let busy = false;
  const post = async (body) => {
    const r = await page
      .api('/desk/api/tryouts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      .catch(() => null);
    if (r && !r.ok && r.status !== 404 && r.status !== 409) return { refused: true };
    return r?.ok ? r.json() : null;
  };
  /** Safari, Firefox and most phones: a card whose code never ends could stop the whole page there, so they're asked, once for each agent. */
  function ask() {
    return new Promise((answer) => {
      const from = performance.now(),
        end = (v) => {
          clearTimeout(timer);
          bar.hidden = true;
          answer(v);
        },
        timer = setTimeout(end, ASK_FOR, null),
        late = (v) => () => {
          if (performance.now() - from > 600) end(v);
        };
      fill(
        bar,
        icon('play'),
        el(
          'div',
          { class: 'tour-says', role: 'status' },
          el('strong', {}, 'Let Claude test its cards here?'),
          el(
            'span',
            {},
            'They run out of sight, with made-up values and nothing from your desk. In this browser, a card whose code never ends could stop the page. Chrome or Edge on a computer is safer.',
          ),
        ),
        el('button', { type: 'button', class: 'tour-word', onclick: late(false) }, 'Not now'),
        el('button', { type: 'button', class: 'tour-main', onclick: late(true) }, 'Let it test'),
      );
      bar.hidden = false;
    });
  }

  /** The server has something to test: { id }. */
  async function heard(job) {
    if (!job || busy) return;
    busy = true;
    try {
      for (let id = job.id; id;) id = await one(id);
    } finally {
      busy = false;
    }
  }
  /** Run this one, and say how it went. Answers the id of the next, when it's one of several that are kept with a card. */
  async function one(id) {
    const t = await post({ id, what: 'take' });
    if (!t?.spec) return;
    if (t.spec.others && !page.sealed()) {
      const stopped = 'This browser can’t seal cards, so none are tested together in it. Chrome or Edge can.';
      return void (await post({ id, what: 'done', result: { stopped } }));
    }
    if (!page.sealed() && !t.yes && !yes.has(t.by)) {
      const said =
        performance.now() - (no.get(t.by) ?? -Infinity) < NOT_NOW
          ? false
          : (await post({ id, what: 'ask' }), await ask());
      if (!said) {
        if (said === false) no.set(t.by, no.get(t.by) ?? performance.now());
        return void (await post({ id, what: said === false ? 'no' : 'unasked' }));
      }
      yes.add(t.by);
      no.delete(t.by);
      if (!(await post({ id, what: 'run' }))?.go) return; // the agent gave up waiting long ago
    }
    let result;
    const less = [];
    try {
      result = await run(id, t.spec, less);
    } catch (e) {
      console.error(e);
      result = { stopped: 'The desk couldn’t run the test.' };
    }
    let next = '';
    const send = async (x) => {
      const r = await post({ id, what: 'done', result: x });
      next = r?.next || '';
      return r;
    };
    await tellHow(send, result, less);
    return next;
  }

  /** less: gets the smaller versions of each picture. spec.others: the cards after the first, which is the one that's tested; spec.cords: what joins them. */
  async function run(id, spec, less) {
    const out = { steps: [], pictures: [] },
      until = performance.now() + ALL,
      many = !!spec.others?.length,
      all = [{ ...spec, card: spec.card || 'this' }, ...(spec.others || [])];
    let stuck = false;
    const wires = many ? makeWires({ cords: spec.cords, copies: () => copies, names: (k) => at(k).name }) : null;
    const copies = new Map(
      all.map((c, i) => [
        c.card,
        makeCopy({ el }, page, {
          src: `/desk/made/try/${id}${i ? `-${i}` : ''}`,
          spec: { ...c, hosts: c.hosts || [], replies: spec.replies, bar: spec.bar },
          until,
          onward: many ? (name, value, picture) => wires.send(c.card, name, value, picture) : null,
        }),
      ]),
    );
    const at = (k) => all.find((c) => c.card === k),
      first = copies.get(all[0].card),
      others = [...copies].slice(1);
    const close = (name, note) => {
      const beside = others.map(([card, c]) => ({ card, name: at(card).name, ...c.since() }));
      const said = beside.filter((x) => x.gave || x.problems);
      out.steps.push({
        step: name,
        ...(note ? { note: String(note).slice(0, 700) } : {}),
        ...first.since(),
        ...(said.length ? { others: said } : {}),
      });
    };
    async function look(card = all[0].card) {
      if (out.pictures.length >= MAX_PICTURES) return `${MAX_PICTURES} pictures is the most.`;
      const r = await copies.get(card).please({ look: true });
      if (typeof r?.picture === 'string') {
        out.pictures.push(r.picture);
        if (many) (out.pictures_of ||= []).push(at(card).name);
        less.push(Array.isArray(r.less) ? r.less.filter((x) => typeof x === 'string') : []);
        return '';
      }
      return `No picture: ${r?.no && !/insecure|taint|Security/i.test(r.no) ? r.no : r ? 'this browser doesn’t let a sealed card be drawn. Chrome does' : 'the card didn’t answer'}.`;
    }
    /** After a step, until nothing goes from card to card any more, or for a moment when something always does. */
    async function settle() {
      await wait(SETTLE);
      for (const t = performance.now(); wires?.busy() && performance.now() - t < FLOWS;) await wait(40);
    }
    /** Which card doesn't answer any more, or null. */
    const silent = async () => {
      const there = await Promise.all([...copies].map(async ([k, c]) => (await c.answers()) || k));
      return there.find((x) => x !== true) ?? null;
    };
    const which = (k) => (many ? `“${at(k).name}”` : 'The card'),
      over = () => [...copies.values()].find((c) => c.ended())?.ended();
    try {
      const up = await Promise.all([...copies].map(async ([k, c]) => (await c.ready()) || k)),
        late = up.find((x) => x !== true);
      if (late) {
        stuck = true;
        close('start');
        out.stopped = `${which(late)} didn’t finish starting within 10 seconds. Its code may never end.`;
        return out;
      }
      wires?.begin();
      await wait(250);
      await settle();
      close('start');
      if (wires?.stopped()) {
        out.stopped = wires.stopped();
        return out;
      }
      for (const s of spec.steps) {
        if (performance.now() > until - 3000) {
          out.stopped = 'The test took too long, so the rest of its steps weren’t done.';
          break;
        }
        const on = s.card || all[0].card,
          name = on === all[0].card ? named(s) : `${named(s)} (on ${at(on).name})`;
        let note = '';
        if ('in' in s) await copies.get(on).put(s.in, s.value);
        else if ('wait' in s) await wait(s.wait);
        else if ('look' in s) note = await look(on);
        else {
          const r = await copies.get(on).please({ step: s });
          note = r ? r.no || r.note : '';
          if (r?.no) out.missed = true;
        }
        await settle();
        const quiet = await silent();
        if (quiet !== null) {
          stuck = true;
          close(name, note);
          out.stopped = `${which(quiet)} stopped answering after this step. Its code may never end.`;
          return out;
        }
        close(name, note);
        if (wires?.stopped()) {
          out.stopped = wires.stopped();
          return out;
        }
      }
      Object.assign(out, await first.told());
      if (many)
        out.others = await Promise.all(
          others.map(async ([card, c]) => ({ card, name: at(card).name, ...(await c.told()) })),
        );
      if (spec.picture) {
        const why = await look();
        if (why) out.no_picture = why;
        for (const [k] of others) if (!why && out.pictures.length < MAX_PICTURES) await look(k);
      }
      wires?.end();
      const size = await first.comfort();
      if (size) out.comfort = size;
      const last = {
          ...first.since(),
          others: others.map(([card, c]) => ({ card, name: at(card).name, ...c.since() })),
        },
        bad = last.others.filter((x) => x.problems);
      if (last.problems || bad.length)
        out.steps.push({
          step: 'afterwards',
          ...(last.gave ? { gave: last.gave } : {}),
          ...(last.problems ? { problems: last.problems } : {}),
          ...(bad.length ? { others: bad } : {}),
        });
      return out;
    } finally {
      const ended = over();
      wires?.end();
      for (const c of copies.values()) c.gone();
      if (ended) out.stopped = ended;
      else if (stuck) page.heal();
    }
  }
  return { heard, bar };
}
