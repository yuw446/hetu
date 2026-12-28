// What Hetu's own cards ask on the internet, as Access shows it (desk/custom/access-links.js).
import assert from 'node:assert/strict';
import test from 'node:test';
import { makeLinks } from '../../desk/custom/access-links.js';

test('what the board stops isn’t asked for, and waits for nobody', () => {
  const seen = [],
    links = makeLinks({
      panes: () => [{ id: 'web', app: 'source', from: 'web', url: 'https://www.a.example/x' }],
      state: () => ({ allowed: false }),
      changed() {},
      rules: { stops: (id, host) => (seen.push([id, host]), 'none') },
    });
  assert.equal(links.accessOf('web').needs[0].counts, false);
  assert.equal(links.count(), 0);
  assert.deepEqual(seen[0], ['web', 'www.a.example'], 'the whole name, as the server’s gate has it');
});

test('each kind of card that asks on the internet says what waits and what’s allowed', async () => {
  const panes = [
      { id: 'web', app: 'source', from: 'web', url: 'https://a.example/x' },
      { id: 'seek', app: 'source', from: 'search', words: 'old maps' },
      { id: 'hub', app: 'source', from: 'github', repo: 'a/b' },
      { id: 'api', app: 'api', does: 'POST', at: 'api.example.com/v1' },
      { id: 'ai', app: 'ai' },
      { id: 'new', app: 'source', from: 'web', url: 'https://b.example/' },
    ],
    state = {
      web: { allowed: false },
      seek: { allowed: true, allowedAt: 5 },
      hub: {},
      api: { asking: [{ chain: 'c1', n: 1, to: 'api.example.com', does: 'POST' }], api: { host: 'api.example.com' } },
      ai: { search: { on: true } },
    };
  let told = 0;
  const shown = [],
    links = makeLinks({
      panes: () => panes,
      state: (id) => state[id],
      fresh: async () => {},
      show: (id) => shown.push(id),
      changed: () => told++,
    });
  assert.equal(links.accessOf('new'), null, 'nothing is said before the server has');
  assert.equal(links.accessOf('hub'), null);
  assert.equal(links.count(), 2);
  const [web] = links.accessOf('web').needs,
    [api] = links.accessOf('api').needs;
  assert.deepEqual([web.link, web.stamp, web.acts.map((x) => x.label)], [panes[0].url, panes[0].url, ['Allow']]);
  assert.ok(!api.acts.some((x) => x.yes), 'a request is allowed on its card, where all of it stands');
  await api.acts[0].go();
  assert.deepEqual(shown, ['api']);
  assert.deepEqual(
    ['seek', 'ai'].map((id) => links.accessOf(id).allowed[0].site),
    ['“old maps”', 'Any words its AI picks'],
  );
  assert.equal(links.notNow('web'), true);
  assert.equal(links.notNow('ai'), false);
  assert.equal(links.count(), 1);
  panes[0].url = 'https://a.example/y';
  assert.equal(links.count(), 2, 'another address is another question');
  told = 0;
  links.look();
  links.look();
  assert.equal(told, 1, 'only when something is another');
  state.api = { asking: [], api: { yes: true, host: 'api.example.com' } };
  assert.equal(links.accessOf('api').allowed[0].name, 'Changes things at api.example.com');
});
