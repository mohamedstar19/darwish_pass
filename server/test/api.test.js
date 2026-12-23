import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

const key = () => randomBytes(32).toString('base64');
const kdf = () => ({ alg: 'argon2id', memory: 65536, iterations: 3, parallelism: 1, salt: randomBytes(16).toString('base64') });
const blob = (s = 'x') => `v1.${Buffer.from('iv-iv-iv-iv-').toString('base64')}.${Buffer.from(s).toString('base64')}`;

function makeApp(extra = {}) {
  return buildApp(loadConfig({ dbFile: ':memory:', secret: 'test-secret', logger: false, webDist: '', ...extra }));
}

async function register(app, email = 'a@example.com') {
  const authKey = key();
  const recoveryAuthKey = key();
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { email, name: 'Test', kdf: kdf(), authKey, protectedKey: blob('vk'), recoveryAuthKey, recoveryKey: blob('rk') },
  });
  assert.equal(res.statusCode, 200, res.body);
  return { ...res.json(), authKey, recoveryAuthKey };
}

test('register, login, wrong password', async (t) => {
  const app = makeApp();
  t.after(() => app.close());
  const acc = await register(app);
  assert.ok(acc.token);

  const ok = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'A@Example.com ', authKey: acc.authKey } });
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.json().protectedKey, blob('vk'));

  const bad = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'a@example.com', authKey: key() } });
  assert.equal(bad.statusCode, 401);

  const dup = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { email: 'a@example.com', kdf: kdf(), authKey: key(), protectedKey: blob(), recoveryAuthKey: key(), recoveryKey: blob() },
  });
  assert.equal(dup.statusCode, 409);
});

test('prelogin hides whether an account exists', async (t) => {
  const app = makeApp();
  t.after(() => app.close());
  const a = await app.inject({ method: 'POST', url: '/api/auth/prelogin', payload: { email: 'nobody@example.com' } });
  const b = await app.inject({ method: 'POST', url: '/api/auth/prelogin', payload: { email: 'nobody@example.com' } });
  assert.equal(a.statusCode, 200);
  assert.deepEqual(a.json(), b.json());
  assert.equal(a.json().kdf.alg, 'argon2id');
});

test('records: same username on many sites stays separate, revisions guard conflicts', async (t) => {
  const app = makeApp();
  t.after(() => app.close());
  const { token } = await register(app);
  const h = { authorization: `Bearer ${token}` };

  for (const id of ['router-clinic', 'router-home', 'router-office']) {
    const r = await app.inject({ method: 'PUT', url: `/api/records/item/${id}`, headers: h, payload: { data: blob(id), baseRevision: 0 } });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().revision, 1);
  }
  const sync = await app.inject({ method: 'GET', url: '/api/sync', headers: h });
  assert.equal(sync.json().records.length, 3);

  const stale = await app.inject({ method: 'PUT', url: '/api/records/item/router-home', headers: h, payload: { data: blob('new'), baseRevision: 0 } });
  assert.equal(stale.statusCode, 409);
  const upd = await app.inject({ method: 'PUT', url: '/api/records/item/router-home', headers: h, payload: { data: blob('new'), baseRevision: 1 } });
  assert.equal(upd.json().revision, 2);

  const del = await app.inject({ method: 'DELETE', url: '/api/records/item/router-home', headers: h });
  assert.equal(del.statusCode, 200);
  const after = await app.inject({ method: 'GET', url: '/api/sync', headers: h });
  assert.deepEqual(after.json().records.map((r) => r.id).sort(), ['router-clinic', 'router-office']);

  const plain = await app.inject({ method: 'PUT', url: '/api/records/item/x', headers: h, payload: { data: 'not encrypted', baseRevision: 0 } });
  assert.equal(plain.statusCode, 400);
});

test('users cannot read each other\'s records', async (t) => {
  const app = makeApp();
  t.after(() => app.close());
  const a = await register(app, 'a@example.com');
  const b = await register(app, 'b@example.com');
  await app.inject({ method: 'PUT', url: '/api/records/item/secret', headers: { authorization: `Bearer ${a.token}` }, payload: { data: blob(), baseRevision: 0 } });
  const sync = await app.inject({ method: 'GET', url: '/api/sync', headers: { authorization: `Bearer ${b.token}` } });
  assert.equal(sync.json().records.length, 0);
  const noAuth = await app.inject({ method: 'GET', url: '/api/sync' });
  assert.equal(noAuth.statusCode, 401);
});

test('change master password revokes other sessions; recovery resets it', async (t) => {
  const app = makeApp();
  t.after(() => app.close());
  const acc = await register(app);
  const other = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'a@example.com', authKey: acc.authKey } });
  const otherToken = other.json().token;

  const newAuth = key();
  const ch = await app.inject({
    method: 'POST',
    url: '/api/account/password',
    headers: { authorization: `Bearer ${acc.token}` },
    payload: { authKey: acc.authKey, newAuthKey: newAuth, kdf: kdf(), protectedKey: blob('vk2') },
  });
  assert.equal(ch.statusCode, 200, ch.body);
  const revoked = await app.inject({ method: 'GET', url: '/api/sync', headers: { authorization: `Bearer ${otherToken}` } });
  assert.equal(revoked.statusCode, 401);

  const start = await app.inject({ method: 'POST', url: '/api/auth/recover/start', payload: { email: 'a@example.com', recoveryAuthKey: acc.recoveryAuthKey } });
  assert.equal(start.json().recoveryKey, blob('rk'));
  const wrong = await app.inject({ method: 'POST', url: '/api/auth/recover/start', payload: { email: 'a@example.com', recoveryAuthKey: key() } });
  assert.equal(wrong.statusCode, 401);

  const finalAuth = key();
  const fin = await app.inject({
    method: 'POST',
    url: '/api/auth/recover/finish',
    payload: { email: 'a@example.com', recoveryAuthKey: acc.recoveryAuthKey, authKey: finalAuth, kdf: kdf(), protectedKey: blob('vk3') },
  });
  assert.equal(fin.statusCode, 200, fin.body);
  const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'a@example.com', authKey: finalAuth } });
  assert.equal(login.json().protectedKey, blob('vk3'));
});

test('closed registration and weak KDF are refused', async (t) => {
  const closed = makeApp({ registration: 'closed' });
  t.after(() => closed.close());
  const r = await closed.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { email: 'a@example.com', kdf: kdf(), authKey: key(), protectedKey: blob(), recoveryAuthKey: key(), recoveryKey: blob() },
  });
  assert.equal(r.statusCode, 403);

  const app = makeApp();
  t.after(() => app.close());
  const weak = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { email: 'a@example.com', kdf: { ...kdf(), memory: 1024 }, authKey: key(), protectedKey: blob(), recoveryAuthKey: key(), recoveryKey: blob() },
  });
  assert.equal(weak.statusCode, 400);
});

test('the Android app (https://localhost) may call the API; other sites may not', async (t) => {
  const app = makeApp({ siteDir: '' });
  t.after(() => app.close());
  const pre = await app.inject({
    method: 'OPTIONS',
    url: '/api/auth/login',
    headers: { origin: 'https://localhost', 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' },
  });
  assert.equal(pre.statusCode, 204);
  assert.equal(pre.headers['access-control-allow-origin'], 'https://localhost');
  assert.match(pre.headers['access-control-allow-headers'], /Authorization/);
  const get = await app.inject({ method: 'GET', url: '/api/health', headers: { origin: 'https://localhost' } });
  assert.equal(get.headers['access-control-allow-origin'], 'https://localhost');
  const evil = await app.inject({ method: 'OPTIONS', url: '/api/auth/login', headers: { origin: 'https://evil.example' } });
  assert.equal(evil.headers['access-control-allow-origin'], undefined);
  const evilGet = await app.inject({ method: 'GET', url: '/api/health', headers: { origin: 'https://evil.example' } });
  assert.equal(evilGet.headers['access-control-allow-origin'], undefined);
});

test('the browser extension may call the API even when its site access is limited', async (t) => {
  const app = makeApp({ siteDir: '' });
  t.after(() => app.close());
  const ext = 'chrome-extension://ocnlhjfngppdacbnapjieoccibelgiho';
  const pre = await app.inject({
    method: 'OPTIONS',
    url: '/api/auth/prelogin',
    headers: { origin: ext, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' },
  });
  assert.equal(pre.statusCode, 204);
  assert.equal(pre.headers['access-control-allow-origin'], ext);
  const post = await app.inject({ method: 'POST', url: '/api/auth/prelogin', headers: { origin: ext }, payload: { email: 'a@example.test' } });
  assert.equal(post.statusCode, 200);
  assert.equal(post.headers['access-control-allow-origin'], ext);
  for (const origin of ['chrome-extension://short', 'https://chrome-extension.example', 'chrome-extension://ocnlhjfngppdacbnapjieoccibelgiho.evil.example']) {
    const r = await app.inject({ method: 'GET', url: '/api/health', headers: { origin } });
    assert.equal(r.headers['access-control-allow-origin'], undefined, origin);
  }
  const page = await app.inject({ method: 'GET', url: '/', headers: { origin: ext } });
  assert.equal(page.headers['access-control-allow-origin'], undefined, 'only the API');
});

test('the Android and extension downloads carry their version: in the file name and next to the button', async (t) => {
  const { mkdtempSync, writeFileSync, mkdirSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const dir = mkdtempSync(path.join(tmpdir(), 'dp-site-'));
  mkdirSync(path.join(dir, 'downloads'));
  writeFileSync(
    path.join(dir, 'index.html'),
    '<a href="/downloads/darwish-pass.apk" download><span>Download for Android</span><!--android-version--></a>' +
      '<a href="/downloads/darwish-pass-extension.zip" download><span>Download the extension</span><!--extension-version--></a>',
  );
  const app0 = makeApp({ siteDir: dir });
  t.after(() => app0.close());
  const before = await app0.inject({ method: 'GET', url: '/' });
  assert.ok(!before.body.includes('class="ver"'), 'no release published: no version shown');

  writeFileSync(path.join(dir, 'downloads', 'DarwishPass-0.2.7.apk'), 'apk');
  writeFileSync(path.join(dir, 'downloads', 'android.json'), JSON.stringify({ version: '0.2.7', file: 'DarwishPass-0.2.7.apk' }));
  const app = makeApp({ siteDir: dir });
  t.after(() => app.close());
  const page = await app.inject({ method: 'GET', url: '/' });
  assert.match(page.body, /href="\/get\/DarwishPass-0\.2\.7\.apk"/);
  assert.match(page.body, /<span class="ver" dir="ltr">v0\.2\.7<\/span><\/a>/);
  const old = await app.inject({ method: 'GET', url: '/downloads/darwish-pass.apk' });
  assert.equal(old.statusCode, 302);
  assert.match(old.headers.location, /^\/downloads\/DarwishPass-0\.2\.7\.apk\?v=[0-9a-f]{10}$/);
  assert.equal((await app.inject({ method: 'GET', url: '/downloads/DarwishPass-0.2.7.apk' })).body, 'apk');
  assert.ok(page.body.includes('href="/downloads/darwish-pass-extension.zip"'), 'extension not published yet: link left as it is');

  writeFileSync(path.join(dir, 'downloads', 'darwish-pass-extension-0.1.6.zip'), 'zip');
  writeFileSync(path.join(dir, 'downloads', 'extension.json'), JSON.stringify({ version: '0.1.6', file: 'darwish-pass-extension-0.1.6.zip' }));
  const app2 = makeApp({ siteDir: dir });
  t.after(() => app2.close());
  const page2 = await app2.inject({ method: 'GET', url: '/' });
  assert.match(page2.body, /href="\/get\/darwish-pass-extension-0\.1\.6\.zip"/);
  assert.match(page2.body, /extension<\/span><span class="ver" dir="ltr">v0\.1\.6<\/span><\/a>/);
  assert.match(page2.body, /Android<\/span><span class="ver" dir="ltr">v0\.2\.7<\/span><\/a>/);
  const oldZip = await app2.inject({ method: 'GET', url: '/downloads/darwish-pass-extension.zip' });
  assert.equal(oldZip.statusCode, 302);
  assert.match(oldZip.headers.location, /^\/downloads\/darwish-pass-extension-0\.1\.6\.zip\?v=[0-9a-f]{10}$/);
});

test('the landing page links its stylesheet with a fingerprint, so caches never mix old CSS with a new page', async (t) => {
  const { mkdtempSync, writeFileSync, mkdirSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const dir = mkdtempSync(path.join(tmpdir(), 'dp-site-'));
  mkdirSync(path.join(dir, 'fonts'));
  writeFileSync(
    path.join(dir, 'index.html'),
    '<link rel="preload" href="/fonts/a.woff2"><link rel="stylesheet" href="/site.css"><script src="/site.js"></script><a href="/downloads/missing.apk">x</a>',
  );
  writeFileSync(path.join(dir, 'site.css'), 'body{color:red}');
  writeFileSync(path.join(dir, 'site.js'), '1');
  writeFileSync(path.join(dir, 'fonts', 'a.woff2'), 'f');

  const app = makeApp({ siteDir: dir });
  t.after(() => app.close());
  const res = await app.inject({ method: 'GET', url: '/' });
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-type'], /text\/html/);
  assert.equal(res.headers['cache-control'], 'no-cache');
  const css = /href="\/site\.css\?v=([0-9a-f]{10})"/.exec(res.body);
  assert.ok(css, res.body);
  assert.match(res.body, /src="\/site\.js\?v=[0-9a-f]{10}"/);
  assert.match(res.body, /href="\/fonts\/a\.woff2"/, 'fonts keep their plain address');
  assert.match(res.body, /href="\/downloads\/missing\.apk"/, 'a missing file is left as it is');
  assert.equal((await app.inject({ method: 'GET', url: `/site.css?v=${css[1]}` })).body, 'body{color:red}');

  // A new stylesheet gets a new address.
  writeFileSync(path.join(dir, 'site.css'), 'body{color:blue}');
  const app2 = makeApp({ siteDir: dir });
  t.after(() => app2.close());
  const css2 = /site\.css\?v=([0-9a-f]{10})/.exec((await app2.inject({ method: 'GET', url: '/' })).body);
  assert.notEqual(css2[1], css[1]);
});

test('secure share links: ciphertext only, limited views, expiry, owner can list and revoke', async (t) => {
  const app = makeApp();
  t.after(() => app.close());
  const a = await register(app, 'owner@example.com');
  const b = await register(app, 'other@example.com');
  const h = { authorization: `Bearer ${a.token}` };
  const HOUR = 60 * 60 * 1000;

  // Odd expiry or view counts are refused; signing in is needed to create one.
  for (const payload of [
    { data: blob('s'), meta: blob('m'), expiresIn: 5, maxViews: 1 },
    { data: blob('s'), meta: blob('m'), expiresIn: HOUR, maxViews: 0 },
    { data: 'plain text', meta: blob('m'), expiresIn: HOUR, maxViews: 1 },
  ]) {
    const r = await app.inject({ method: 'POST', url: '/api/shares', headers: h, payload });
    assert.equal(r.statusCode, 400, JSON.stringify(payload));
  }
  const anon = await app.inject({ method: 'POST', url: '/api/shares', payload: { data: blob('s'), meta: blob('m'), expiresIn: HOUR, maxViews: 1 } });
  assert.equal(anon.statusCode, 401);

  const made = await app.inject({ method: 'POST', url: '/api/shares', headers: h, payload: { data: blob('secret'), meta: blob('m'), expiresIn: HOUR, maxViews: 2 } });
  assert.equal(made.statusCode, 200, made.body);
  const { id } = made.json();
  assert.match(id, /^[a-f0-9]{32}$/);

  // Looking does not use a view; opening does, and the last view removes the link.
  const peek = await app.inject({ method: 'GET', url: `/api/shares/${id}` });
  assert.equal(peek.json().viewsLeft, 2);
  assert.equal(peek.json().data, undefined);
  const first = await app.inject({ method: 'POST', url: `/api/shares/${id}/open` });
  assert.equal(first.json().data, blob('secret'));
  assert.equal(first.json().viewsLeft, 1);

  // The owner sees it; another account doesn't and can't revoke it.
  const list = await app.inject({ method: 'GET', url: '/api/shares', headers: h });
  assert.deepEqual(list.json().shares.map((s) => [s.id, s.meta, s.viewsLeft]), [[id, blob('m'), 1]]);
  const otherList = await app.inject({ method: 'GET', url: '/api/shares', headers: { authorization: `Bearer ${b.token}` } });
  assert.equal(otherList.json().shares.length, 0);
  await app.inject({ method: 'DELETE', url: `/api/shares/${id}`, headers: { authorization: `Bearer ${b.token}` } });

  const second = await app.inject({ method: 'POST', url: `/api/shares/${id}/open` });
  assert.equal(second.statusCode, 200);
  assert.equal(second.json().viewsLeft, 0);
  const third = await app.inject({ method: 'POST', url: `/api/shares/${id}/open` });
  assert.equal(third.statusCode, 404);
  assert.equal(third.json().error, 'share_gone');

  // Revoking ends it at once.
  const again = (await app.inject({ method: 'POST', url: '/api/shares', headers: h, payload: { data: blob('x'), meta: blob('m'), expiresIn: HOUR, maxViews: 5 } })).json();
  await app.inject({ method: 'DELETE', url: `/api/shares/${again.id}`, headers: h });
  assert.equal((await app.inject({ method: 'GET', url: `/api/shares/${again.id}` })).statusCode, 404);
  assert.equal((await app.inject({ method: 'GET', url: '/api/shares/not-an-id' })).statusCode, 404);

  // Deleting the account deletes its links.
  const last = (await app.inject({ method: 'POST', url: '/api/shares', headers: h, payload: { data: blob('x'), meta: blob('m'), expiresIn: HOUR, maxViews: 5 } })).json();
  await app.inject({ method: 'POST', url: '/api/account/delete', headers: h, payload: { authKey: a.authKey } });
  assert.equal((await app.inject({ method: 'GET', url: `/api/shares/${last.id}` })).statusCode, 404);
});

test('the share viewer page is served at /s/', async (t) => {
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const dir = mkdtempSync(path.join(tmpdir(), 'dp-web-'));
  writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>app</title>');
  const app = makeApp({ webDist: dir });
  t.after(() => app.close());
  const res = await app.inject({ method: 'GET', url: '/s/' });
  assert.equal(res.statusCode, 200);
  assert.match(res.body, /<title>app<\/title>/);
  const bare = await app.inject({ method: 'GET', url: '/s' });
  assert.equal(bare.statusCode, 302);
});
