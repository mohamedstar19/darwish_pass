import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDb } from '../src/db.js';

const DAY = 86_400_000;
const key = () => randomBytes(32).toString('base64');
const blob = (s = 'x') => `v1.${Buffer.from('iv-iv-iv-iv-').toString('base64')}.${Buffer.from(s).toString('base64')}`;
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36';

/** A server with a published app and extension, an owner account and one customer. */
async function setup(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'dp-admin-'));
  const downloads = path.join(dir, 'downloads');
  mkdirSync(downloads);
  writeFileSync(path.join(dir, 'index.html'), '<a href="/downloads/darwish-pass.apk" download>a</a>');
  writeFileSync(path.join(downloads, 'DarwishPass-0.2.8.apk'), 'apk');
  writeFileSync(path.join(downloads, 'android.json'), JSON.stringify({ version: '0.2.8', file: 'DarwishPass-0.2.8.apk' }));
  writeFileSync(path.join(downloads, 'darwish-pass-extension-0.1.9.zip'), 'zip');
  writeFileSync(path.join(downloads, 'extension.json'), JSON.stringify({ version: '0.1.9', file: 'darwish-pass-extension-0.1.9.zip' }));
  const dbFile = path.join(dir, 'test.db');
  const start = (extra) => buildApp(loadConfig({ dbFile, secret: 'test-secret', logger: false, webDist: '', siteDir: dir, trustProxy: true, ...extra }));
  let app = start();
  const call = async (method, url, { token, payload, ip = '10.0.0.1', headers } = {}) => {
    const res = await app.inject({ method, url, payload, headers: { 'user-agent': CHROME, 'cf-connecting-ip': ip, ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers } });
    return { status: res.statusCode, headers: res.headers, text: res.body, json: () => res.json() };
  };
  const register = async (email, device) => {
    const r = await call('POST', '/api/auth/register', {
      payload: {
        email, name: 'Name of ' + email.split('@')[0], device, authKey: key(), protectedKey: blob('vk'), recoveryAuthKey: key(), recoveryKey: blob('rk'),
        kdf: { alg: 'argon2id', memory: 65536, iterations: 3, parallelism: 1, salt: randomBytes(16).toString('base64') },
      },
    });
    assert.equal(r.status, 200, r.text);
    return { id: r.json().user.id, token: r.json().token };
  };
  const owner = await register('owner@example.test', 'Edge · Windows');
  const customer = await register('customer@example.test', 'Darwish Pass · Android');
  // The owner's id is known once the account exists; it goes in the settings and the server restarts.
  await app.close();
  app = start({ adminIds: [owner.id] });
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const sql = (fn) => {
    const db = openDb(dbFile);
    try {
      return fn(db);
    } finally {
      db.close();
    }
  };
  return { call, owner, customer, sql, overview: async () => (await call('GET', '/api/admin/overview', { token: owner.token })).json() };
}

test('only the owner opens the dashboard', async (t) => {
  const { call, owner, customer } = await setup(t);
  for (const url of ['/api/admin/overview', `/api/admin/customers/${owner.id}/devices`]) {
    assert.equal((await call('GET', url)).status, 401, 'signed out');
    assert.equal((await call('GET', url, { token: 'nonsense' })).status, 401);
    const r = await call('GET', url, { token: customer.token });
    assert.equal(r.status, 403, 'an ordinary account');
    assert.deepEqual(r.json(), { error: 'forbidden' });
    assert.equal((await call('GET', url, { token: owner.token })).status, 200);
  }
  assert.equal((await call('GET', '/api/sync', { token: owner.token })).json().user.admin, true);
  assert.equal((await call('GET', '/api/sync', { token: customer.token })).json().user.admin, undefined);
});

test('the dashboard lists every customer, and nothing secret about them', async (t) => {
  const { call, owner, customer, sql, overview } = await setup(t);
  for (const id of ['a1', 'a2']) await call('PUT', `/api/records/item/${id}`, { token: customer.token, payload: { data: blob('secret'), baseRevision: 0 } });
  await call('PUT', '/api/records/settings/main', { token: customer.token, payload: { data: blob('settings'), baseRevision: 0 } });
  const soon = Date.now() + 5 * DAY;
  sql((db) => db.prepare("UPDATE users SET phone = '+201012345678', otp_enabled = 1, sub_state = 'trial', sub_until = ?, license_req_id = 7, license_req_state = 'pending' WHERE id = ?").run(soon, customer.id));

  const o = await overview();
  assert.equal(o.customers.length, 1, 'the owner is not a customer');
  const c = o.customers.find((x) => x.id === customer.id);
  assert.equal(c.email, 'customer@example.test');
  assert.equal(c.name, 'Name of customer');
  assert.equal(c.phone, '+201012345678');
  assert.equal(c.otp, true);
  assert.equal(c.entries, 2, 'entries only, not settings');
  assert.equal(c.devices, 1);
  assert.ok(c.lastSeen >= c.createdAt);
  assert.deepEqual(c.subscription, { state: 'trial', until: soon, hasKey: false });
  assert.deepEqual(c.request, { id: 7, state: 'pending' });

  const all = JSON.stringify(o);
  for (const [name, value] of Object.entries(sql((db) => db.prepare('SELECT kdf, auth_hash, protected_key, recovery_hash, recovery_key FROM users WHERE id = ?').get(customer.id)))) assert.ok(!all.includes(value), name);
  assert.ok(!all.includes(blob('secret')));

  const devices = (await call('GET', `/api/admin/customers/${customer.id}/devices`, { token: owner.token })).json().devices;
  assert.equal(devices.length, 1);
  assert.match(devices[0].device.en, /Android phone, the Darwish Pass app/);
  assert.equal((await call('GET', '/api/admin/customers/nobody/devices', { token: owner.token })).status, 404);
});

test('a trial that has run out shows as ended, even before the customer comes back', async (t) => {
  const { customer, sql, overview } = await setup(t);
  sql((db) => db.prepare("UPDATE users SET sub_state = 'trial', sub_until = ? WHERE id = ?").run(Date.now() - DAY, customer.id));
  assert.equal((await overview()).customers.find((x) => x.id === customer.id).subscription.state, 'expired');
});

test('downloads are counted once each, per app and version', async (t) => {
  const { call, sql, overview } = await setup(t);
  assert.deepEqual((await overview()).downloads.apps.map((a) => [a.name, a.current, a.total]), [['android', '0.2.8', 0], ['extension', '0.1.9', 0]]);

  assert.match((await call('GET', '/')).text, /href="\/get\/DarwishPass-0\.2\.8\.apk"/);
  const go = await call('GET', '/get/DarwishPass-0.2.8.apk');
  assert.equal(go.status, 302);
  assert.match(go.headers.location, /^\/downloads\/DarwishPass-0\.2\.8\.apk\?v=[0-9a-f]{10}$/);
  assert.equal(go.headers['cache-control'], 'no-store', 'a cached redirect would not be counted');
  assert.equal((await call('GET', go.headers.location)).text, 'apk');

  await call('GET', '/get/DarwishPass-0.2.8.apk'); // a double click
  await call('GET', '/get/DarwishPass-0.2.8.apk', { ip: '10.0.0.2' }); // somebody else
  await call('GET', '/get/DarwishPass-0.2.1.apk', { ip: '10.0.0.3' }); // an old link gives the current version
  await call('GET', '/downloads/darwish-pass.apk', { ip: '10.0.0.4' }); // and so does the first address
  await call('GET', '/get/darwish-pass-extension-0.1.9.zip');
  // None of these is a person downloading the app.
  await call('GET', '/get/DarwishPass-0.2.8.apk', { ip: '10.0.0.5', headers: { 'user-agent': 'WhatsApp/2.24 A' } });
  await call('GET', '/get/DarwishPass-0.2.8.apk', { ip: '10.0.0.6', headers: { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' } });
  await call('GET', '/get/DarwishPass-0.2.8.apk', { ip: '10.0.0.7', headers: { 'sec-purpose': 'prefetch;prerender' } });
  await call('HEAD', '/get/DarwishPass-0.2.8.apk', { ip: '10.0.0.8' });
  assert.equal((await call('GET', '/get/something-else.apk')).headers.location, '/');

  sql((db) => db.prepare("INSERT INTO downloads VALUES ('2026-01-05', 'android', '0.2.7', 40)").run());
  const { since, apps } = (await overview()).downloads;
  assert.equal(since, '2026-01-05');
  assert.deepEqual(apps[0], { name: 'android', current: '0.2.8', total: 44, today: 4, week: 4, month: 4, versions: [{ version: '0.2.8', n: 4 }, { version: '0.2.7', n: 40 }] });
  assert.equal(apps[1].total, 1);
});
