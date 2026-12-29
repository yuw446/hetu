// The privacy notice and the user agreement for AIs (src/agents/own-terms.js): they can read both, none can agree, and a friend's AI waits until its person has.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootAuth, connect, POLICY_ENV } from '../helpers.js';
import { TOOLS } from '../../src/agents/own.js';
import { TERMS_TOOLS } from '../../../src/terms.js';

const OWNER = 'fran@example.com',
  ANA = 'ana@example.com',
  ADMIN = 'a'.repeat(40);
const details = {
  who: 'Test Owner, Test Lab',
  contact: 'hi@example.com',
  place: 'Testland',
  age: '18',
  server: 'Testland',
  host: 'Testhost',
  backups: 'Copies are kept at home.',
  law: 'Testland',
};
const ENV = { ...POLICY_ENV, OWNER_EMAILS: OWNER, SIGNIN_EMAILS: `${OWNER},${ANA}`, OWN_BOARDS: '1' };

/** Ana's browser, and an AI of Ana's. agree: whether Ana pressed "I agree" before connecting it. */
async function house(t, { terms = { details }, agree = false } = {}) {
  const s = await bootAuth(t, { env: ENV, dev: ANA, terms }),
    press = (version = terms.version ?? 1) => s.call('/agree', { method: 'POST', form: { version, rd: '/' } });
  await s.call('/login?rd=/');
  if (agree) await press();
  const { tok } = await connect(s.call, `${s.base}/boards/mcp`);
  const rpc = async (method, params = {}) => {
    const r = await fetch(`${s.base}/boards/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${tok.access_token}` },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    });
    return (await r.json()).result;
  };
  const use = async (name, args = {}) => {
    const r = await rpc('tools/call', { name, arguments: args });
    return r.isError ? { no: r.content[0].text } : r.structuredContent;
  };
  return { ...s, press, rpc, use, rows: () => s.db.prepare('SELECT count(*) AS n FROM agreed').get().n };
}

test('an AI waits until its person has agreed, and is told where they do that', async (t) => {
  const s = await house(t),
    link = `${s.base}/agree`;
  assert.ok((await s.rpc('initialize')).instructions.includes(link), 'said as it connects');
  const boards = s.db.prepare('SELECT count(*) AS n FROM desk_boards');
  const was = boards.get().n;
  for (const x of TOOLS.filter((x) => x.name !== 'privacy_notice')) {
    const { no } = await s.use(x.name, { name: 'New', kind: 'slider' });
    assert.ok(no?.includes(link), x.name);
    assert.match(no, /You can’t do it for them/);
  }
  assert.equal(boards.get().n, was, 'nothing was made');
  const told = await s.use('privacy_notice');
  assert.equal(told.person.agreed_to_this_version, false);
  assert.ok(told.person.next.includes(link));
  assert.equal(s.rows(), 0, 'nothing an AI called has agreed for them');

  await s.press();
  assert.ok((await s.use('board_make', { name: 'New' })).board.id, 'the same connection goes on at once');
  assert.ok(!(await s.rpc('initialize')).instructions.includes(link));
  const after = (await s.use('privacy_notice')).person;
  assert.equal(after.agreed_to_this_version, true);
  assert.equal(after.last_agreed.version, 1);
  assert.equal(after.next, undefined);
});

test('a new version holds an AI that was let through before, and says what changed', async (t) => {
  const s = await house(t, { terms: { details, version: 2, changed: 'Something new.' }, agree: true });
  assert.equal((await s.use('board_get')).no?.includes('/agree') ?? false, false);
  s.db.prepare('UPDATE agreed SET version = 1').run();
  assert.match((await s.use('board_get')).no, /\/agree/);
  const told = await s.use('privacy_notice');
  assert.deepEqual([told.version, told.what_changed, told.person.last_agreed.version], [2, 'Something new.', 1]);
  await s.press(1);
  assert.match((await s.use('board_get')).no, /\/agree/, 'agreeing to the older one isn’t enough');
});

test('it gives the points of both texts, or all of one, as the pages have them', async (t) => {
  const s = await house(t),
    told = await s.use('privacy_notice');
  assert.deepEqual(
    told.texts.map((x) => [x.whole, x.link]),
    [
      ['privacy', `${s.base}/privacy`],
      ['agreement', `${s.base}/terms`],
    ],
  );
  assert.match(told.last_changed, /^\d{4}-\d\d-\d\d$/);
  for (const whole of ['privacy', 'agreement']) {
    const { text, texts } = await s.use('privacy_notice', { whole });
    assert.equal(texts, undefined);
    assert.match(text, /Test Owner/);
    assert.match(text, /## Changes/);
    assert.doesNotMatch(text, /\{\w+\}|\]\(\//, 'no blanks, and links that work outside Hetu');
  }
  assert.match((await s.use('privacy_notice', { whole: 'constructor' })).no, /whole is one of: privacy, agreement/);
});

test('without a notice there’s no such tool, and nobody waits', async (t) => {
  const s = await house(t, { terms: { details: { ...details, who: '' } } });
  assert.ok(!(await s.rpc('tools/list')).tools.some((x) => x.name === 'privacy_notice'));
  assert.match((await s.use('privacy_notice')).no, /no privacy notice/);
  assert.ok((await s.use('board_make', { name: 'New' })).board.id);
});

test('the owner’s AIs can read it on Hetu’s own MCP, and are never held up', async (t) => {
  const s = await bootAuth(t, { env: ENV, adminToken: ADMIN, terms: { details } });
  const ask = async (args) => {
    const r = await fetch(`${s.base}/admin/desk`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${ADMIN}` },
      body: JSON.stringify({ tool: TERMS_TOOLS[0].name, args }),
    });
    return { status: r.status, ...(await r.json()) };
  };
  const told = await ask();
  assert.equal(told.status, 200);
  assert.deepEqual(told.person, { runs_this_hetu: true, asked_to_agree: false });
  assert.match((await ask({ whole: 'agreement' })).text, /This is an agreement/);
  assert.equal((await ask(null)).status, 200);
  assert.equal((await ask({ whole: 'x' })).status, 400);
});
