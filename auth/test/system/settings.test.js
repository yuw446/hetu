import assert from 'node:assert/strict';
import test from 'node:test';
import { problemIn } from '../../src/system/settings.js';

const RIGHT = () => ({
  PROD: true,
  base: 'https://hetu.example.com',
  google: { clientId: 'a', secret: 'b' },
  policy: {
    signin: new Set(['fran@example.com']),
    owners: new Set(['fran@example.com']),
    apps: new Map([['hetu', { emails: new Set(['fran@example.com']), share: 'off' }]]),
  },
});

test('Hetu doesn’t start with a setting that lets the wrong people in, or nobody', () => {
  /** What's wrong once one thing is changed. */
  const wrong = (cfg, change = () => {}) => {
    const x = RIGHT();
    change(x);
    return problemIn(cfg, x);
  };
  assert.equal(wrong({}), '');
  assert.match(
    wrong({}, (x) => (x.base = 'http://hetu.example.com')),
    /^BASE_URL/,
  );
  assert.match(
    wrong({}, (x) => (x.google.secret = '')),
    /^GOOGLE_/,
  );
  assert.match(
    wrong({ DEV_LOGIN_EMAIL: 'a@example.com' }, (x) => x.policy.signin.clear()),
    /^SIGNIN_EMAILS/,
  );
  assert.match(
    wrong({}, (x) => x.policy.apps.clear()),
    /^No APP_/,
  );
  assert.match(
    wrong({}, (x) => (x.policy.apps.get('hetu').emails = '*')),
    /^APP_HETU_EMAILS/,
  );
  assert.match(
    wrong({}, (x) => (x.policy.apps.get('hetu').share = 'on')),
    /^APP_HETU_SHARE/,
  );
  assert.match(
    wrong({}, (x) => {
      x.policy.apps.set('erb', { emails: '*', share: 'on' });
      x.policy.owners.clear();
    }),
    /^OWNER_EMAILS/,
  );
  assert.match(wrong({ ALERT_WEBHOOK_URL: 'http://a.example.com' }), /^ALERT_WEBHOOK_URL/);
  assert.match(wrong({ ADMIN_TOKEN: 'short' }), /32 characters/);
  assert.match(
    wrong({ ADMIN_TOKEN: 'a'.repeat(40) }, (x) => x.policy.owners.clear()),
    /^ADMIN_TOKEN is set/,
  );
  assert.match(wrong({ COOKIE_DOMAIN: 'a b' }), /^COOKIE_DOMAIN/);
  assert.match(wrong({ SESSION_COOKIE: 'a-b' }), /^SESSION_COOKIE/);
  assert.match(wrong({ SHELF_FROM: 'http://localhost/shelf/' }), /^SHELF_FROM/);
});
