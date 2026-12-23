import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { fakeGateway, fakeLicensor } from './fakes.js';

const key = () => randomBytes(32).toString('base64');
const kdf = () => ({ alg: 'argon2id', memory: 65536, iterations: 3, parallelism: 1, salt: randomBytes(16).toString('base64') });
const blob = (s = 'x') => `v1.${Buffer.from('iv-iv-iv-iv-').toString('base64')}.${Buffer.from(s).toString('base64')}`;

async function setup(t, { otp = true, licensor = true } = {}) {
  const gw = await fakeGateway();
  const lic = await fakeLicensor({ keys: { 'GOOD-1111-2222': { expiresAt: Date.now() + 365 * 86_400_000 } } });
  const app = buildApp(
    loadConfig({
      dbFile: ':memory:',
      secret: 'test-secret',
      logger: false,
      webDist: '',
      siteDir: '',
      otpUrl: gw.url,
      otpApiKey: otp ? gw.apiKey : '',
      licensorUrl: lic.url,
      licensorProduct: licensor ? lic.productId : '',
    }),
  );
  t.after(() => {
    app.close();
    gw.close();
    lic.close();
  });
  const call = async (method, url, payload, token) => {
    const res = await app.inject({ method, url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
    return { status: res.statusCode, body: res.json() };
  };
  return { app, gw, lic, call };
}

async function register(call, email = 'owner@example.test') {
  const authKey = key();
  const recoveryAuthKey = key();
  const r = await call('POST', '/api/auth/register', {
    email, name: 'T', kdf: kdf(), authKey, protectedKey: blob('vk'), recoveryAuthKey, recoveryKey: blob('rk'),
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { email, authKey, recoveryAuthKey, token: r.body.token };
}

test('health reports which integrations are on', async (t) => {
  const { call } = await setup(t, { otp: false });
  const r = await call('GET', '/api/health');
  assert.deepEqual(r.body.features, { otp: false, subscriptions: true });
});

test('WhatsApp code: add a number, then every new device needs a code', async (t) => {
  const { call, gw } = await setup(t);
  const acc = await register(call);

  assert.equal((await call('POST', '/api/account/phone', { phone: '12' }, acc.token)).body.error, 'invalid_phone');
  const start = await call('POST', '/api/account/phone', { phone: '0101 234 5678', lang: 'ar' }, acc.token);
  assert.equal(start.status, 200);
  assert.equal(start.body.phoneHint, '+20•••••••678');
  assert.deepEqual(gw.state.sent.at(-1), { phone: '+201012345678', lang: 'ar', template: 'login' });
  assert.equal((await call('POST', '/api/account/phone/verify', { challenge: start.body.challenge, code: '000000' === gw.state.lastCode ? '111111' : '000000' }, acc.token)).body.error, 'otp_wrong');
  const done = await call('POST', '/api/account/phone/verify', { challenge: start.body.challenge, code: gw.state.lastCode }, acc.token);
  assert.equal(done.status, 200);
  assert.equal(done.body.otp.enabled, true);
  assert.ok(done.body.trustToken);

  // Correct master password on a new device: no session yet, a code instead.
  const login = await call('POST', '/api/auth/login', { email: acc.email, authKey: acc.authKey });
  assert.equal(login.body.otpRequired, true);
  assert.equal(login.body.token, undefined);
  // Wrong master password: no code is sent.
  const sentBefore = gw.state.sent.length;
  assert.equal((await call('POST', '/api/auth/login', { email: acc.email, authKey: key() })).status, 401);
  assert.equal(gw.state.sent.length, sentBefore);

  assert.equal((await call('POST', '/api/auth/login/otp', { challenge: login.body.challenge, code: 'abc' })).body.error, 'otp_wrong');
  const ok = await call('POST', '/api/auth/login/otp', { challenge: login.body.challenge, code: gw.state.lastCode, trust: true });
  assert.equal(ok.status, 200);
  assert.ok(ok.body.token && ok.body.trustToken && ok.body.protectedKey);
  // The challenge is single-use.
  assert.equal((await call('POST', '/api/auth/login/otp', { challenge: login.body.challenge, code: gw.state.lastCode })).body.error, 'otp_expired');

  // A trusted device signs in with the master password alone.
  const trusted = await call('POST', '/api/auth/login', { email: acc.email, authKey: acc.authKey, trustToken: ok.body.trustToken });
  assert.ok(trusted.body.token);
  assert.equal(trusted.body.otpRequired, undefined);
  // Someone else's trust token does not help.
  const other = await register(call, 'other@example.test');
  const foreign = await call('POST', '/api/auth/login', { email: other.email, authKey: other.authKey, trustToken: ok.body.trustToken });
  assert.ok(foreign.body.token, 'other account has no code, signs in normally');

  // Turning it off needs the master password.
  assert.equal((await call('POST', '/api/account/otp/disable', { authKey: key() }, acc.token)).status, 403);
  const off = await call('POST', '/api/account/otp/disable', { authKey: acc.authKey }, acc.token);
  assert.equal(off.body.otp.enabled, false);
  assert.ok((await call('POST', '/api/auth/login', { email: acc.email, authKey: acc.authKey })).body.token);
});

async function confirmNumber(call, gw, acc) {
  const start = await call('POST', '/api/account/phone', { phone: '01012345678', lang: 'ar' }, acc.token);
  const done = await call('POST', '/api/account/phone/verify', { challenge: start.body.challenge, code: gw.state.lastCode }, acc.token);
  assert.equal(done.status, 200);
  assert.equal(done.body.otp.alerts, true, 'alerts are on by default');
  return done.body.trustToken;
}

test('locked phone: the recovery code stands in for the WhatsApp code, after the master password', async (t) => {
  const { app, call, gw } = await setup(t);
  const acc = await register(call);
  await confirmNumber(call, gw, acc);
  const other = await register(call, 'other@example.test');

  // The recovery code alone, without a sign-in that passed the master password, opens nothing.
  assert.equal((await call('POST', '/api/auth/login/recovery', { recoveryAuthKey: acc.recoveryAuthKey })).body.error, 'otp_expired');
  const login = await call('POST', '/api/auth/login', { email: acc.email, authKey: acc.authKey });
  const { challenge } = login.body;
  assert.ok(challenge);
  for (const wrong of [key(), other.recoveryAuthKey, undefined]) {
    const r = await call('POST', '/api/auth/login/recovery', { challenge, recoveryAuthKey: wrong });
    assert.equal(r.status, 401);
    assert.equal(r.body.error, 'invalid_recovery');
  }
  // A wrong code doesn't end the sign-in; the right one works once.
  const twice = await Promise.all([1, 2].map(() => call('POST', '/api/auth/login/recovery', { challenge, recoveryAuthKey: acc.recoveryAuthKey, trust: true, device: 'Chrome · Windows' })));
  assert.deepEqual(twice.map((r) => r.status).sort(), [200, 400]);
  const ok = twice.find((r) => r.status === 200);
  assert.ok(ok.body.token && ok.body.protectedKey);
  assert.equal(ok.body.trustToken, undefined, 'a borrowed device is never remembered');
  assert.equal((await call('GET', '/api/sync', undefined, ok.body.token)).status, 200);
  assert.equal((await call('GET', '/api/sync', undefined, acc.token)).status, 200, 'the other devices stay signed in');
  assert.equal((await call('POST', '/api/auth/login/otp', { challenge, code: gw.state.lastCode })).body.error, 'otp_expired');

  // The owner is told how it happened.
  await app.alertsSettled();
  assert.match(gw.state.messages.at(-1).text, /كود الاستعادة/);
  const link = /\/r\/#([A-Za-z0-9_-]{43})/.exec(gw.state.messages.at(-1).text)[1];
  assert.equal((await call('GET', `/api/alerts/${link}`)).body.kind, 'code');
});

test('locked phone: guessing the recovery code is stopped after 10 tries', async (t) => {
  const { call, gw } = await setup(t);
  const acc = await register(call);
  await confirmNumber(call, gw, acc);
  const { challenge } = (await call('POST', '/api/auth/login', { email: acc.email, authKey: acc.authKey })).body;
  // The three places that take the code share one limit.
  const tries = [];
  for (let i = 0; i < 10; i++) {
    const [url, body] = [
      ['/api/auth/login/recovery', { challenge }],
      ['/api/auth/recover/address', { email: acc.email }],
      ['/api/auth/recover/start', { email: acc.email }],
    ][i % 3];
    tries.push((await call('POST', url, { ...body, recoveryAuthKey: key() })).status);
  }
  assert.deepEqual([...new Set(tries)], [401]);
  assert.equal((await call('POST', '/api/auth/login/recovery', { challenge, recoveryAuthKey: acc.recoveryAuthKey })).status, 429);
});

test('WhatsApp alert at every sign-in, with a link that signs that device out', async (t) => {
  const { app, call, gw } = await setup(t);
  const acc = await register(call);
  const trust = await confirmNumber(call, gw, acc);
  assert.equal(gw.state.messages.length, 0, 'confirming the number sends no alert');

  // A remembered device signs in without a code: the alert is the owner's only sign of it.
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/login',
    headers: { host: 'pass.example.test' },
    payload: { email: acc.email, authKey: acc.authKey, trustToken: trust, lang: 'ar', device: 'Chrome · Windows *Not you? Reset at* http://evil.example/reset' },
  });
  const session = res.json().token;
  assert.ok(session);
  await app.alertsSettled();
  const m = gw.state.messages.at(-1);
  assert.equal(m.phone, '+201012345678');
  assert.match(m.text, /تسجيل دخول جديد/);
  assert.match(m.text, /كمبيوتر Windows، متصفح Chrome/);
  assert.match(m.text, /ow•••@example\.test/);
  assert.doesNotMatch(m.text, /evil|Reset/, 'nothing the client sends reaches the message as text');
  const token = m.text.match(/https?:\/\/pass\.example\.test\/r\/#([A-Za-z0-9_-]{43})/)?.[1];
  assert.ok(token, m.text);

  const info = await call('GET', `/api/alerts/${token}`);
  assert.equal(info.body.kind, 'login');
  assert.equal(info.body.device.en, 'Windows computer, Chrome browser');
  assert.equal(info.body.signedOut, false);
  assert.equal((await call('GET', '/api/account', null, session)).status, 200);

  // "Not you?" signs that session out, and remembered devices need the code again.
  assert.equal((await call('POST', `/api/alerts/${token}/signout`)).status, 200);
  assert.equal((await call('GET', '/api/account', null, session)).status, 401);
  assert.equal((await call('GET', `/api/alerts/${token}`)).body.signedOut, true);
  assert.equal((await call('POST', `/api/alerts/${token}/signout`)).status, 200, 'pressing it twice is fine');
  assert.equal((await call('GET', '/api/account', null, acc.token)).status, 200, 'the owner stays signed in');
  const again = await call('POST', '/api/auth/login', { email: acc.email, authKey: acc.authKey, trustToken: trust, lang: 'en' });
  assert.equal(again.body.otpRequired, true);
  assert.equal((await call('GET', '/api/alerts/nope')).status, 404);
  assert.equal((await call('POST', `/api/alerts/${'a'.repeat(43)}/signout`)).status, 404);

  // A sign-in with the WhatsApp code alerts too, in the language of the last sign-in.
  const before = gw.state.messages.length;
  const ok = await call('POST', '/api/auth/login/otp', { challenge: again.body.challenge, code: gw.state.lastCode, trust: true, device: 'Darwish Pass · Android' });
  assert.ok(ok.body.token);
  await app.alertsSettled();
  assert.equal(gw.state.messages.length, before + 1);
  assert.match(gw.state.messages.at(-1).text, /new sign-in/);
  assert.match(gw.state.messages.at(-1).text, /Android phone, the Darwish Pass app/);

  // Turned off: sign-ins send nothing.
  assert.equal((await call('POST', '/api/account/alerts', { on: 'yes' }, acc.token)).status, 400);
  assert.equal((await call('POST', '/api/account/alerts', { on: false }, acc.token)).body.otp.alerts, false);
  const n = gw.state.messages.length;
  assert.ok((await call('POST', '/api/auth/login', { email: acc.email, authKey: acc.authKey, trustToken: ok.body.trustToken })).body.token);
  await app.alertsSettled();
  assert.equal(gw.state.messages.length, n);
});

test('alerts: a gateway that refuses messages never blocks a sign-in; a password change is reported', async (t) => {
  const { app, call, gw } = await setup(t);
  const acc = await register(call);
  const trust = await confirmNumber(call, gw, acc);
  gw.state.messagesAllowed = false; // "Allow general messages" off in darwish-otp
  const r = await call('POST', '/api/auth/login', { email: acc.email, authKey: acc.authKey, trustToken: trust });
  assert.ok(r.body.token);
  await app.alertsSettled();
  assert.equal(gw.state.messages.length, 0);

  gw.state.messagesAllowed = true;
  const ch = await call('POST', '/api/account/password', { authKey: acc.authKey, kdf: kdf(), protectedKey: blob('vk2'), newAuthKey: key() }, acc.token);
  assert.equal(ch.status, 200, JSON.stringify(ch.body));
  await app.alertsSettled();
  assert.match(gw.state.messages.at(-1).text, /تغيير كلمة المرور الرئيسية/);
});

test('alerts: "send a test message" reaches the number, and says why when it can’t', async (t) => {
  const { call, gw } = await setup(t);
  const acc = await register(call);
  assert.equal((await call('POST', '/api/account/alerts/test', { lang: 'ar' }, acc.token)).body.error, 'otp_not_enabled');
  await confirmNumber(call, gw, acc);

  const ok = await call('POST', '/api/account/alerts/test', { lang: 'ar' }, acc.token);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.match(ok.body.phoneHint, /678$/);
  const m = gw.state.messages.at(-1);
  assert.equal(m.phone, '+201012345678');
  assert.match(m.text, /رسالة تجربة/);
  assert.match(m.text, /ow•••@example\.test/);
  assert.match(m.key, /^dp-test-/);

  gw.state.messagesAllowed = false; // "Allow general messages" off in darwish-otp
  const off = await call('POST', '/api/account/alerts/test', { lang: 'en' }, acc.token);
  assert.equal(off.status, 502);
  assert.deepEqual(off.body, { error: 'messages_not_enabled', reason: 'messages_not_enabled' });

  gw.state.messagesAllowed = true;
  const en = await call('POST', '/api/account/alerts/test', { lang: 'en' }, acc.token);
  assert.equal(en.status, 200);
  assert.match(gw.state.messages.at(-1).text, /test message/);
  assert.equal((await call('POST', '/api/account/alerts/test', { lang: 'en' }, acc.token)).status, 429, 'three an hour');
  assert.equal((await call('POST', '/api/account/alerts/test', {})).status, 401);
});

test('a login challenge locks after too many wrong codes', async (t) => {
  const { call, gw } = await setup(t);
  const acc = await register(call);
  const start = await call('POST', '/api/account/phone', { phone: '+201112223334' }, acc.token);
  await call('POST', '/api/account/phone/verify', { challenge: start.body.challenge, code: gw.state.lastCode }, acc.token);
  const login = await call('POST', '/api/auth/login', { email: acc.email, authKey: acc.authKey });
  const wrong = gw.state.lastCode === '999999' ? '888888' : '999999';
  const results = [];
  for (let i = 0; i < 4; i++) results.push((await call('POST', '/api/auth/login/otp', { challenge: login.body.challenge, code: wrong })).body.error);
  assert.deepEqual(results, ['otp_wrong', 'otp_wrong', 'otp_locked', 'otp_expired']);
});

test('subscription: trial, read-only after it ends, licence key unlocks', async (t) => {
  const { call, lic } = await setup(t);
  const acc = await register(call);
  const put = (id, kind = 'item', base = 0) => call('PUT', `/api/records/${kind}/${id}`, { data: blob(id), baseRevision: base }, acc.token);

  const first = await call('GET', '/api/account', undefined, acc.token);
  assert.equal(first.body.subscription.state, 'trial');
  assert.ok(first.body.subscription.until > Date.now());
  assert.equal((await put('a1')).status, 200);

  lic.state.trialExpired = true;
  const ended = await call('GET', '/api/account/subscription', undefined, acc.token);
  assert.equal(ended.body.subscription.state, 'expired');
  assert.equal((await put('a2')).body.error, 'subscription_expired');
  assert.equal((await put('s1', 'settings')).status, 200, 'settings still save');
  const sync = await call('GET', '/api/sync', undefined, acc.token);
  assert.equal(sync.status, 200);
  assert.equal(sync.body.records.filter((r) => r.kind === 'item').length, 1, 'vault stays readable');

  const bad = await call('POST', '/api/account/subscription', { licenseKey: 'NOPE-0000-0000' }, acc.token);
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error, 'license_invalid');
  assert.equal(bad.body.reason, 'اللايسنس مش موجودة');
  const good = await call('POST', '/api/account/subscription', { licenseKey: 'good-1111-2222' }, acc.token);
  assert.equal(good.status, 200);
  assert.equal(good.body.subscription.state, 'active');
  assert.equal((await put('a2')).status, 200);
});

test('every account files an activation request in licensor; approving it there activates the account', async (t) => {
  const { call, lic } = await setup(t);
  const acc = await register(call, 'new.customer@example.test');
  const first = await call('GET', '/api/account', undefined, acc.token);
  assert.equal(first.body.subscription.state, 'trial');
  assert.deepEqual(first.body.subscription.request, { id: 1, state: 'pending' });
  assert.equal(lic.state.requests.length, 1);
  const [req] = lic.state.requests;
  assert.equal(req.machineName, 'T — new.customer@example.test');
  assert.match(req.note, /^درويش باس: حساب جديد\. التجربة المجانية حتى \d{4}-\d{2}-\d{2}$/);

  // Waiting for the owner: the trial goes on, and nothing is filed twice.
  const waiting = await call('GET', '/api/account/subscription', undefined, acc.token);
  assert.equal(waiting.body.subscription.state, 'trial');
  assert.equal(lic.state.requests.length, 1);

  const licenceKey = lic.approve(1, 30);
  const s = await call('GET', '/api/account/subscription', undefined, acc.token);
  assert.equal(s.body.subscription.state, 'active');
  assert.equal(s.body.subscription.hasKey, true);
  assert.deepEqual(s.body.subscription.request, { id: 1, state: 'approved' });
  assert.ok(Math.abs(s.body.subscription.until - (Date.now() + 30 * 86_400_000)) < 60_000);
  assert.ok(!JSON.stringify(s.body).includes(licenceKey), 'the key itself never goes to the app');
  const put = await call('PUT', '/api/records/item/r1', { data: blob(), baseRevision: 0 }, acc.token);
  assert.equal(put.status, 200);
});

test('activation request: sent later when licensor is busy; rejected or deleted leaves the trial running', async (t) => {
  const { call, lic } = await setup(t);
  lic.state.busy = true;
  const acc = await register(call);
  const first = await call('GET', '/api/account', undefined, acc.token);
  assert.equal(first.body.subscription.state, 'trial');
  assert.equal(first.body.subscription.request, null);

  lic.state.busy = false;
  const later = await call('GET', '/api/account/subscription', undefined, acc.token);
  assert.deepEqual(later.body.subscription.request, { id: 1, state: 'pending' });

  lic.reject(1);
  const rejected = await call('GET', '/api/account/subscription', undefined, acc.token);
  assert.equal(rejected.body.subscription.state, 'trial');
  assert.deepEqual(rejected.body.subscription.request, { id: 1, state: 'rejected' });
  await call('GET', '/api/account/subscription', undefined, acc.token);
  assert.equal(lic.state.requests.length, 1, 'a rejected request is not filed again');

  const other = await register(call, 'second@example.test');
  await call('GET', '/api/account', undefined, other.token);
  assert.equal(lic.state.requests.length, 2);
  lic.remove(2);
  const gone = await call('GET', '/api/account/subscription', undefined, other.token);
  assert.equal(gone.body.subscription.state, 'trial');
  assert.deepEqual(gone.body.subscription.request, { id: 2, state: 'gone' });
  await call('GET', '/api/account/subscription', undefined, other.token);
  assert.equal(lic.state.requests.length, 1, 'a deleted request is not filed again');
});

test('licensor outage never locks anyone out', async (t) => {
  const { call, lic } = await setup(t);
  lic.state.down = true;
  const acc = await register(call);
  const s = await call('GET', '/api/account', undefined, acc.token);
  assert.equal(s.body.subscription.state, 'unknown');
  assert.equal((await call('PUT', '/api/records/item/x1', { data: blob(), baseRevision: 0 }, acc.token)).status, 200);
});

test('without licensor configured, subscriptions are off', async (t) => {
  const { call } = await setup(t, { licensor: false });
  const acc = await register(call);
  assert.equal((await call('GET', '/api/account', undefined, acc.token)).body.subscription.state, 'off');
  assert.equal((await call('POST', '/api/account/subscription', { licenseKey: 'GOOD-1111-2222' }, acc.token)).status, 404);
});
