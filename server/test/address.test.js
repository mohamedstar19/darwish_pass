// The vault's address: secret when VAULT_PATH is set, and never given to somebody who isn't signed in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

const WORD = 'k7m2x9q4w8r3t6pz';
const key = () => randomBytes(32).toString('base64');
const blob = `v1.${Buffer.from('iv-iv-iv-iv-').toString('base64')}.${Buffer.from('x').toString('base64')}`;

function start(t, vaultPath) {
  const dir = mkdtempSync(path.join(tmpdir(), 'dp-address-'));
  const [webDist, siteDir] = ['web', 'site'].map((d) => path.join(dir, d));
  mkdirSync(path.join(webDist, 'assets'), { recursive: true });
  mkdirSync(siteDir);
  writeFileSync(path.join(webDist, 'index.html'), '<head><script src="/app/assets/index.js"></script></head>THE-APP');
  writeFileSync(path.join(webDist, 'assets', 'index.js'), 'code');
  writeFileSync(path.join(webDist, 'sw.js'), 'WORKER');
  writeFileSync(path.join(webDist, 'manifest.webmanifest'), '{"start_url":"./"}');
  writeFileSync(path.join(siteDir, 'index.html'), 'LANDING <a data-vault href="/app/">open</a> <a href="/join/">create</a>');
  const app = buildApp(loadConfig({ dbFile: ':memory:', secret: 'test-secret', logger: false, webDist, siteDir, vaultPath }));
  t.after(async () => {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return async (url, opts = {}) => {
    const r = await app.inject({ method: 'GET', url, ...opts });
    return { status: r.statusCode, to: r.headers.location, headers: r.headers, body: r.body, json: () => r.json() };
  };
}

const account = () => ({
  method: 'POST',
  payload: {
    email: 'me@example.test', name: 'Me', authKey: key(), protectedKey: blob, recoveryAuthKey: key(), recoveryKey: blob,
    kdf: { alg: 'argon2id', memory: 65536, iterations: 3, parallelism: 1, salt: randomBytes(16).toString('base64') },
  },
});

test('the privacy policy opens for everybody, in both languages, without the vault’s address', async (t) => {
  const siteDir = path.join(import.meta.dirname, '../../site');
  const app = buildApp(loadConfig({ dbFile: ':memory:', secret: 'test-secret', logger: false, webDist: '', siteDir, vaultPath: WORD }));
  t.after(() => app.close());
  const r = await app.inject('/privacy');
  assert.equal(r.statusCode, 200);
  assert.match(r.headers['content-type'], /text\/html/);
  for (const s of ['سياسة الخصوصية', 'Limited Use', 'info@darwish-tech.com']) assert.ok(r.body.includes(s), s);
  assert.match(r.body, /site\.css\?v=[0-9a-f]{10}/);
  assert.ok(!r.body.includes(WORD));
  assert.equal((await app.inject('/privacy/')).headers.location, '/privacy');
  assert.match((await app.inject('/')).body, /href="\/privacy"/);
});

test('how to delete an account opens for everybody, in both languages, without the vault’s address', async (t) => {
  const siteDir = path.join(import.meta.dirname, '../../site');
  const app = buildApp(loadConfig({ dbFile: ':memory:', secret: 'test-secret', logger: false, webDist: '', siteDir, vaultPath: WORD }));
  t.after(() => app.close());
  const r = await app.inject('/delete-account');
  assert.equal(r.statusCode, 200);
  for (const s of ['حذف حساب درويش باس', 'Delete your Darwish Pass account', 'info@darwish-tech.com']) assert.ok(r.body.includes(s), s);
  assert.ok(!r.body.includes(WORD));
  assert.equal((await app.inject('/delete-account/')).headers.location, '/delete-account');
  assert.match((await app.inject('/privacy')).body, /href="\/delete-account"/);
  assert.throws(() => loadConfig({ dbFile: ':memory:', vaultPath: 'delete-account' }));
});

test('with a secret address, the vault opens there and nowhere else', async (t) => {
  const get = start(t, WORD);
  const vault = await get(`/${WORD}/`);
  assert.equal(vault.status, 200);
  assert.match(vault.body, /THE-APP/);
  assert.match(vault.body, new RegExp(`<meta name="vault-path" content="/${WORD}/"`));
  assert.match(vault.headers['x-robots-tag'], /noindex/);
  assert.equal((await get(`/${WORD}`)).to, `/${WORD}/`);
  assert.equal((await get(`/${WORD}/sw.js`)).body, 'WORKER');
  assert.equal((await get(`/${WORD}/manifest.webmanifest`)).status, 200);

  for (const old of ['/app', '/app/']) assert.equal((await get(old)).to, '/#open', old);
  for (const guess of ['/app/index.html', '/app/index%2Ehtml', '/app/INDEX.HTML', '/app//index.html', '/app/x/../index.html', '/app/anything', '/vault/', '/login', `/${WORD.toUpperCase()}/`, `/${WORD.slice(0, -1)}/`]) {
    const r = await get(guess);
    assert.ok(!r.body.includes('THE-APP') && r.status !== 200, `${guess}: ${r.status}`);
  }
  assert.match((await get('/app/sw.js')).body, /unregister/, 'vaults installed at the old address let go of it');
  assert.equal((await get('/app/assets/index.js')).body, 'code', 'the files stay where every page can load them');
});

test('nothing a stranger can open gives the secret address away', async (t) => {
  const get = start(t, WORD);
  for (const url of ['/', '/index.html', '/join/', '/s/', '/r/', '/family/', '/app/', '/app/sw.js', '/app/manifest.webmanifest', '/app/assets/index.js', '/robots.txt', '/api/health', '/api/account', '/api/sync', '/api/nothing', '/get/nothing']) {
    const r = await get(url);
    assert.ok(!(r.body + JSON.stringify(r.headers)).includes(WORD), url);
  }
  assert.match((await get('/')).body, /<a data-vault hidden>/, 'the button waits for a signed-in account');
  assert.match((await get('/join/')).body, /THE-APP/, 'new customers can still create an account');
  const wrong = await get('/api/auth/login', { method: 'POST', payload: { email: 'me@example.test', authKey: key() } });
  assert.equal(wrong.status, 401);
  assert.ok(!wrong.body.includes(WORD));

  const joined = await get('/api/auth/register', account());
  assert.equal(joined.json().user.vaultPath, `/${WORD}/`);
  const mine = await get('/api/account', { headers: { authorization: `Bearer ${joined.json().token}` } });
  assert.equal(mine.json().user.vaultPath, `/${WORD}/`);
});

test('the recovery code tells its owner where the vault opens, and nobody else', async (t) => {
  const get = start(t, WORD);
  const me = account();
  await get('/api/auth/register', me);
  const ask = (payload) => get('/api/auth/recover/address', { method: 'POST', payload });
  const { email, recoveryAuthKey } = me.payload;
  for (const payload of [{ email }, { email, recoveryAuthKey: key() }, { email: 'nobody@example.test', recoveryAuthKey }, { recoveryAuthKey }]) {
    const r = await ask(payload);
    assert.ok(r.status === 401 || r.status === 400, String(r.status));
    assert.ok(!(r.body + JSON.stringify(r.headers)).includes(WORD));
  }
  assert.deepEqual((await ask({ email: ` ${email.toUpperCase()}`, recoveryAuthKey })).json(), { vaultPath: `/${WORD}/` });
});

test('without one, the vault stays at /app/ and the site links to it', async (t) => {
  const get = start(t, '');
  assert.match((await get('/app/')).body, /<meta name="vault-path" content="\/app\/"/);
  assert.equal((await get('/app')).to, '/app/');
  assert.equal((await get('/app/sw.js')).body, 'WORKER');
  assert.match((await get('/app/anything')).body, /THE-APP/);
  assert.match((await get('/')).body, /<a data-vault href="\/app\/">/);
});

test('an address the site already uses, or one that would not work, is refused at start', () => {
  for (const bad of ['api', '/join/', 's', 'a b', 'a/b', '../x']) assert.throws(() => loadConfig({ dbFile: ':memory:', secret: 'x', vaultPath: bad }), /VAULT_PATH/, bad);
  assert.equal(loadConfig({ dbFile: ':memory:', secret: 'x', vaultPath: `/${WORD}/` }).vaultPath, `/${WORD}/`);
});
