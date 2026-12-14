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
  const r = await call('POST', '/api/auth/register', {
    email, name: 'T', kdf: kdf(), authKey, protectedKey: blob('vk'), recoveryAuthKey: key(), recoveryKey: blob('rk'),
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { email, authKey, token: r.body.token };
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
