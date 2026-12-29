// A computer lent to a friend for pictures (src/system/loans.js), in both people's browsers: the friend agrees by a press of their own and makes one, and the owner
// lends, sees how it went and takes it back. The computer here is made up and its name is odd on purpose. With PICTURES=<folder> it leaves pictures there.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { makeClients } from '../src/system/clients.js';
import { ME, openDesk } from './open.js';
import { card, until } from './use.js';

const OWNER = 'owner@example.com',
  ANA = 'ana@example.com',
  ODD = 'Zork-9000',
  TERM = 'a'.repeat(32),
  MODEL = 'klein-4b',
  DAY = 24 * 3600_000;
const paint = (id, x, w = 336) => ({ id, app: 'paint', x, y: 0, w, h: w < 300 ? 340 : 376 });
const shot = async (page, name) => {
  if (!process.env.PICTURES) return;
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(process.env.PICTURES, `${name}.png`) });
};

/** A computer of this owner's, connected and lending. say(x): what it answers the picture it was last given with. */
async function connect(t, base, token, extra = {}) {
  const line = new AbortController(),
    H = { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    jobs = [],
    gone = [];
  t.after(() => line.abort());
  const res = await fetch(`${base}/desk/client/jobs?run=r`, { headers: H, signal: line.signal });
  (async () => {
    let text = '';
    try {
      for await (const c of res.body) {
        text += Buffer.from(c);
        for (let i; (i = text.indexOf('\n\n')) >= 0; text = text.slice(i + 2)) {
          const x = /^data: (.*)$/m.exec(text.slice(0, i)),
            what = x && JSON.parse(x[1]);
          if (what) (what.type === 'job' ? jobs : gone).push(what);
        }
      }
    } catch {}
  })();
  const post = (p, body) => fetch(base + p, { method: 'POST', headers: H, body: JSON.stringify(body) });
  const offer = (lent) =>
    post('/desk/client/offer', {
      version: '0.15.30',
      offers: [
        { id: 'klein', engine: 'picture', name: 'FLUX.2 klein 4B', on: true, joins: 6 },
        ...(lent
          ? [
              {
                id: MODEL,
                engine: 'picture-lent',
                name: 'FLUX.2 klein 4B',
                on: true,
                joins: 3,
                used: 0,
                most: 30,
                term: TERM,
                ...extra,
              },
            ]
          : []),
      ],
    });
  await offer(true);
  const say = (...all) => {
    const job = jobs.at(-1);
    return post('/desk/client/say', {
      says: all.map((x) => ({ job: job.job, n: (job.n = (job.n ?? -1) + 1), ...x })),
    });
  };
  return { jobs, gone, say, offer };
}
const pair = (db, email) => {
  const c = makeClients({ db });
  return c.pair({ code: c.code(email).code, name: ODD, system: 'Windows', abilities: ['model'] }).token;
};
/** A small picture as a model gives one. */
async function kite(browser) {
  const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
  await page.setContent(
    '<body style="margin:0"><svg width="512" height="512"><rect width="512" height="512" fill="#bcd6e2"/><rect y="350" width="512" height="162" fill="#4c7f95"/><path d="M290 90l70 90-90 110-50-100z" fill="#c8392f"/><path d="M270 290q-60 60-20 120" fill="none" stroke="#7a2a24" stroke-width="3"/></svg>',
  );
  const jpeg = await page.screenshot({ type: 'jpeg' });
  await page.close();
  return jpeg.toString('base64');
}

test('a friend reads what they agree to, agrees with a press of their own, and has a picture made', async (t) => {
  let token;
  const now = Date.now();
  const d = await openDesk(
    t,
    [
      [
        'first',
        'First',
        { camera: { x: 40, y: 60, scale: 1 }, panes: [paint('pic', 0), paint('slim', 380, 240), paint('late', 670)] },
      ],
    ],
    {
      scale: 2,
      viewport: { width: 1100, height: 560 },
      env: () => ({ OWNER_EMAILS: OWNER, SIGNIN_EMAILS: `${OWNER},${ME}` }),
      seed(db) {
        token = pair(db, OWNER);
      },
    },
  );
  const { page, base, errors } = d,
    pc = await connect(t, base, token);
  // Lent straight in the database: how an owner does it is the next test.
  const db = new DatabaseSync(path.join(d.dir, 'auth.db'), { timeout: 5000 });
  t.after(() => db.close());
  const computer = db.prepare('SELECT id FROM desk_computers').get().id;
  db.prepare(
    'INSERT INTO desk_loans (id, owner, computer, email, called, model, term, most, adds, at, until) VALUES (?, ?, ?, ?, ?, ?, ?, 2, 1, ?, ?)',
  ).run('ln-0000000000000001', OWNER, computer, ME, 'Mei', MODEL, TERM, now, now + 30 * DAY);
  await page.goto(`${base}/?board=first`);
  const pic = card(page, 'pic');
  await pic.getByRole('button', { name: /^Use .*computer$/ }).waitFor();
  await shot(page, 'friend-1-offered');
  await page.waitForTimeout(900); // the page passes over a press this soon
  await pic.getByRole('button', { name: /^Use .*computer$/ }).click();
  const agree = pic.getByRole('button', { name: 'Agree', exact: true });
  await agree.waitFor();
  await pic.getByText('Copies stay on that computer for 7 days').waitFor();
  // A press from a script isn't the friend's.
  await page.waitForTimeout(800);
  await agree.evaluate((b) => b.click());
  await page.waitForTimeout(300);
  assert.equal(db.prepare('SELECT agreed FROM desk_loans').get().agreed, null);
  await shot(page, 'friend-2-words');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot(page, 'friend-2-words-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await agree.click();
  await agree.waitFor({ state: 'hidden' });
  assert.ok(db.prepare('SELECT agreed FROM desk_loans').get().agreed);

  await pic.locator('textarea').first().fill('A red kite over a calm sea');
  await pic.getByRole('button', { name: 'Make', exact: true }).click();
  await until('the picture goes to the computer', () => pc.jobs.length, Boolean);
  const { request } = pc.jobs[0];
  assert.deepEqual(Object.keys(request).sort(), ['called', 'frame', 'loan', 'pictures', 'term', 'words']);
  assert.match(request.words, /red kite/);
  await pc.say({ took: true });
  await shot(page, 'friend-3-making');
  await pc.say({ text: await kite(d.browser) }, { done: true });
  await pic.locator('.paint-look img').first().waitFor();
  await pic.getByText('1 left today').waitFor();
  await shot(page, 'friend-4-made');

  // The words again, from the choices.
  await pic
    .getByRole('button', { name: /prompt/i })
    .first()
    .click();
  await pic.locator('.paint-set .ai-mind').first().click();
  await pic.getByRole('button', { name: 'What you agreed to' }).click();
  await pic.getByText('Leave out').waitFor();
  assert.equal(await agree.isVisible(), false);
  await shot(page, 'friend-5-again');
  await pic.getByRole('button', { name: 'Back', exact: true }).click();

  // An odd failure at the computer: a fixed sentence here, and neither its name nor its words.
  await pic
    .getByRole('button', { name: /^(Make|Make again|Again)$/ })
    .first()
    .click();
  await until(
    'the second one goes there',
    () => pc.jobs.length,
    (n) => n === 2,
  );
  await pc.say({ took: true }, { error: `${ODD} C:\\Users\\zork blew up` });
  await page.waitForTimeout(800);
  await shot(page, 'friend-6-failed');
  const seen = await page.evaluate(() => document.body.innerHTML);
  assert.ok(!/zork/i.test(seen), 'the computer’s name or its error is on the friend’s page');
  const state = JSON.stringify(await (await page.request.get(`${base}/desk/api/state`)).json());
  assert.ok(!/zork|klein|desk_loan/i.test(state), 'the state names the computer or its model');

  // On the narrow card, by a real press on it.
  const slim = card(page, 'slim');
  await slim.getByRole('button', { name: /^Use .*computer$/ }).click();
  await shot(page, 'friend-7-narrow');
  await slim.locator('.paint-set .ai-mind').first().click();
  await slim.getByRole('button', { name: 'What you agreed to' }).click();
  await shot(page, 'friend-7-narrow-words');
  await slim.getByRole('button', { name: 'Back', exact: true }).click();
  db.prepare("INSERT INTO desk_loan_runs (loan, at, ms, how) VALUES ('ln-0000000000000001', ?, 9000, 'made')").run(now);
  await page.reload();
  await slim.getByText('You’ve made today’s 2 pictures').waitFor();
  await page.waitForTimeout(800);
  await shot(page, 'friend-7-used');
  // Taken back at the computer itself.
  await pc.offer(false);
  await until('the loan ends', () => db.prepare('SELECT ended FROM desk_loans').get().ended, Boolean);
  await card(page, 'late')
    .getByRole('button', { name: /^Use .*computer$/ })
    .waitFor({ state: 'hidden' });
  await slim.getByText('That computer isn’t lent to you any more').waitFor();
  await shot(page, 'friend-8-ended');
  assert.deepEqual(errors, []);
});

test('the owner lends a computer in Settings with a check, sees how a picture went, and takes it back', async (t) => {
  let token;
  const d = await openDesk(t, [['first', 'First', { panes: [] }]], {
    scale: 2,
    viewport: { width: 1000, height: 900 },
    passkey: true,
    env: () => ({ SIGNIN_EMAILS: `${ME},${ANA}` }),
    seed(db) {
      token = pair(db, ME);
    },
  });
  const { page, base, errors } = d;
  const db = new DatabaseSync(path.join(d.dir, 'auth.db'), { timeout: 5000 });
  t.after(() => db.close());
  db.prepare(
    "INSERT INTO members (email, app, invited_by, depth, can_invite, created_at) VALUES (?, 'invento', ?, 1, 0, 1)",
  ).run(ANA, ME);
  const settings = async () => {
    await page.locator('.bar-top button').first().click();
    await page
      .getByRole('menuitem', { name: /^Settings/ })
      .or(page.getByRole('button', { name: /^Settings/ }))
      .first()
      .click();
    await page.locator('.settings-win .win-item', { hasText: 'Computers' }).click();
  };
  await page.waitForTimeout(900);
  await settings();
  const part = page.locator('.lending');
  await part.getByText('To lend pictures').waitFor();
  await part.scrollIntoViewIfNeeded();
  await shot(page, 'owner-1-none');
  await connect(t, base, token);
  const add = part.getByRole('button', { name: 'Lend to a friend' });
  await until('it can be lent', () => add.isEnabled(), Boolean);
  await add.click();
  const form = part.getByRole('form', { name: 'Lend to a friend' });
  await form.getByLabel('Who').selectOption(ANA);
  await form.getByLabel('What you call them').fill('Mei');
  await form.locator('.card-go').scrollIntoViewIfNeeded();
  await shot(page, 'owner-2-form');
  await form.getByRole('button', { name: 'Lend', exact: true }).click();
  const check = page.getByRole('button', { name: /Touch ID|passkey|Windows Hello|Face ID/ }).first();
  await check.waitFor();
  await shot(page, 'owner-3-check');
  await check.click();
  await part.getByText('hasn’t agreed yet').waitFor();

  const { id } = db.prepare('SELECT id FROM desk_loans WHERE ended IS NULL').get(),
    ran = db.prepare('INSERT INTO desk_loan_runs (loan, at, ms, how) VALUES (?, ?, ?, ?)'),
    now = Date.now();
  db.prepare('UPDATE desk_loans SET agreed = ?, words = 1').run(now);
  ran.run(id, now - 900_000, 9000, 'made');
  ran.run(id, now - 600_000, 4000, 'needed');
  ran.run(id, now - 60_000, 0, 'game');
  await part.getByText('made in 9 s').waitFor();
  await part.getByText('1 of 10 today').waitFor();
  await part.scrollIntoViewIfNeeded();
  await shot(page, 'owner-4-list');
  await page.emulateMedia({ colorScheme: 'dark' });
  await shot(page, 'owner-4-list-dark');
  await page.setViewportSize({ width: 390, height: 800 });
  await part.scrollIntoViewIfNeeded();
  await shot(page, 'owner-5-phone');
  await add.click();
  await form.locator('.card-go').scrollIntoViewIfNeeded();
  await shot(page, 'owner-6-phone-form');
  await form.getByRole('button', { name: 'Put this away' }).click();
  await part.getByRole('button', { name: 'Stop lending to Mei' }).click();
  await part.getByText('Nobody yet').waitFor();
  assert.ok(db.prepare('SELECT ended FROM desk_loans WHERE id = ?').get(id).ended);
  assert.deepEqual(errors, []);
});
