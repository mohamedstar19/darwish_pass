// Drives the real background worker (bundled) against a real server, with a fake `chrome` API.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { buildApp } from '../../server/src/app.js';
import { loadConfig } from '../../server/src/config.js';
import { fakeGateway } from '../../server/test/fakes.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = mkdtempSync(path.join(tmpdir(), 'dpm-ext-'));
const MASTER = 'Copper-Lantern-Harbor-42-Violin';

function fakeStore() {
  let data = {};
  return {
    async get(keys) {
      if (keys == null) return { ...data };
      const list = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
      return Object.fromEntries(list.filter((k) => k in data).map((k) => [k, data[k]]));
    },
    async set(o) {
      data = { ...data, ...structuredClone(o) };
    },
    async remove(keys) {
      for (const k of [].concat(keys)) delete data[k];
    },
    async clear() {
      data = {};
    },
  };
}

let listener;
const tabs = {};
const sent = [];
globalThis.chrome = {
  runtime: { id: 'ext', getURL: (p) => `chrome-extension://ext/${p}`, onMessage: { addListener: (fn) => (listener = fn) } },
  storage: { local: fakeStore(), session: fakeStore() },
  alarms: { create() {}, onAlarm: { addListener() {} } },
  tabs: {
    onRemoved: { addListener() {} },
    get: async (id) => tabs[id],
    query: async () => [{ id: 21 }],
    sendMessage: async (tabId, msg) => sent.push({ tabId, msg }),
  },
};

const popup = { id: 'ext', url: 'chrome-extension://ext/popup.html' };
const page = (tabId, url, frameId = 0) => ({ id: 'ext', url, frameId, tab: { id: tabId, url } });
const call = (msg, sender) =>
  new Promise((resolve, reject) => listener(msg, sender, (r) => (r.ok ? resolve(r.result) : reject(new Error(r.error)))));

let app;
let baseUrl;
let gw;
let h;
let ids = {};

before(async () => {
  gw = await fakeGateway();
  app = buildApp(loadConfig({ dbFile: ':memory:', secret: 'x', logger: false, webDist: '', siteDir: '', vaultPath: 'k7m2x9q4', otpUrl: gw.url, otpApiKey: gw.apiKey }));
  baseUrl = await app.listen({ port: 0, host: '127.0.0.1' });

  // Bundle the web crypto helpers (to create the account) and the background worker.
  const helper = path.join(tmp, 'helper.ts');
  writeFileSync(
    helper,
    `export * from ${JSON.stringify(path.join(here, '../../web/src/crypto/vault-crypto.ts'))};
     export * from ${JSON.stringify(path.join(here, '../../web/src/lib/api.ts'))};`,
  );
  await build({ entryPoints: { helper, background: path.join(here, '../src/background.ts') }, bundle: true, format: 'esm', outdir: tmp, logLevel: 'error' });
  h = await import(pathToFileURL(path.join(tmp, 'helper.js')).href);

  // Create an account and seed it the way the web app would.
  h.setBaseUrl(baseUrl);
  const kdf = { ...h.newKdfParams(), memory: 19456, iterations: 2 };
  const master = await h.keysFromPassword(MASTER, kdf);
  const recovery = await h.keysFromRecoveryCode(h.generateRecoveryCode());
  const { vaultKey, wrapped } = await h.createVaultKey([master.wrapKey, recovery.wrapKey]);
  const reg = await h.api.register({
    email: 'me@example.test', name: 'T', kdf, authKey: master.authKey,
    protectedKey: wrapped[0], recoveryAuthKey: recovery.authKey, recoveryKey: wrapped[1],
  });
  h.setToken(reg.token);
  const now = Date.now();
  const seed = {
    clinic: { type: 'device', title: 'Router', label: 'Clinic', host: '192.168.1.1', username: 'admin', password: 'Clinic#1' },
    home: { type: 'device', title: 'Router', label: 'Home', host: '192.168.1.1', username: 'admin', password: 'Home#2' },
    google: { type: 'login', title: 'Example', urls: ['https://accounts.example.com'], username: 'me', password: 'Ex#3' },
    bank: { type: 'login', title: 'Bank', urls: ['https://mybank.example'], username: 'owner', password: 'Bank#4', reprompt: true },
    // Phone apps. Their package reads like a site's name, but realbank.app may belong to anybody.
    phoneApp: { type: 'login', title: 'App, saved on the phone', urls: ['androidapp://com.realbank.app'], username: 'sara', password: 'App#5' },
    googleApp: { type: 'login', title: 'App, from Google', urls: ['android://AbC-_1==@com.realbank.app/'], username: 'sara', password: 'App#6' },
    iosApp: { type: 'login', title: 'App, from an iPhone', urls: ['iosapp://com.realbank.app'], username: 'sara', password: 'App#7' },
    both: { type: 'login', title: 'App and site', urls: ['android://AbC-_1==@com.shop.app/', 'https://sarashop.example'], username: 'sara', password: 'Shop#8' },
  };
  for (const [key, d] of Object.entries(seed)) {
    const id = crypto.randomUUID();
    ids[key] = id;
    await h.api.putRecord('item', id, await h.encryptJson(vaultKey, { ...d, createdAt: now, updatedAt: now }, `item:${id}`), 0);
  }

  await import(pathToFileURL(path.join(tmp, 'background.js')).href);
});

after(async () => {
  await app.close();
  gw.close();
});

test('the manifest lets the worker run WebAssembly (Argon2id needs it; Chrome blocks it by default)', async () => {
  const { readFileSync } = await import('node:fs');
  const manifest = JSON.parse(readFileSync(path.join(here, '../src/manifest.json'), 'utf8'));
  const csp = manifest.content_security_policy?.extension_pages ?? '';
  assert.match(csp, /script-src 'self' 'wasm-unsafe-eval'/);
  assert.doesNotMatch(csp, /'unsafe-eval'|https?:/, 'nothing beyond WebAssembly');
});

/** Stands between the extension and the server; `fault(req, res)` returns true when it handled the request itself. */
async function flakyFront(fault) {
  const seen = [];
  const front = createServer(async (req, res) => {
    seen.push(req.url);
    if (fault(req, res, seen.length)) return;
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const r = await fetch(baseUrl + req.url, { method: req.method, headers: { 'content-type': 'application/json' }, body: chunks.length ? Buffer.concat(chunks) : undefined });
    res.writeHead(r.status, { 'content-type': 'application/json' }).end(await r.text());
  });
  await new Promise((r) => front.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${front.address().port}`, seen, close: () => (front.closeAllConnections(), front.close()) };
}
const signInAt = (serverUrl) => call({ type: 'login', serverUrl, email: 'nobody@example.test', password: 'Not-a-real-password-1' }, popup);
const page502 = (res, status) => (res.writeHead(status, { 'content-type': 'text/html' }).end('<h1>Cloudflare</h1>'), true);

test('nothing is read or sent before the user agrees in the popup', async () => {
  const shop = page(20, 'https://shop.example.net/login');
  assert.equal((await call({ type: 'status' }, popup)).agreed, false);
  assert.equal(await call({ type: 'capture', url: shop.url, username: 'x', password: 'Before#1' }, shop), null);
  assert.equal(await call({ type: 'pendingSave' }, shop), null);
  await assert.rejects(signInAt(baseUrl), /agree_first/);
  assert.equal(await call({ type: 'agree' }, shop), null, 'a page can’t agree for the user');
  assert.equal((await call({ type: 'status' }, shop)).agreed, false);

  sent.length = 0;
  await call({ type: 'agree' }, popup);
  assert.equal((await call({ type: 'status' }, popup)).agreed, true);
  assert.deepEqual(sent, [{ tabId: 21, msg: { type: 'agreed' } }], 'open pages are told');
  assert.equal(await call({ type: 'capture', url: shop.url, username: 'x', password: 'After#1' }, shop), true);
  await call({ type: 'dismissSave' }, shop);
});

test('people who were already signed in are not asked to agree again', async () => {
  await chrome.storage.local.remove('agreed');
  await chrome.storage.local.set({ protectedKey: 'x' });
  assert.equal((await call({ type: 'status' }, popup)).agreed, true);
  await chrome.storage.local.remove('protectedKey');
  await chrome.storage.local.set({ agreed: true });
});

test('the store package: manifest at the top, both languages, the store’s limits, no spare permission', async () => {
  const { readFileSync, existsSync } = await import('node:fs');
  const src = (f) => JSON.parse(readFileSync(path.join(here, '../src', f), 'utf8'));
  const m = src('manifest.json');
  assert.deepEqual(m.permissions, ['storage', 'alarms', 'webRequest'], 'each one needs a reason in extension/store/listing.md');
  assert.equal(m.version, JSON.parse(readFileSync(path.join(here, '../package.json'), 'utf8')).version);
  for (const lang of ['en', 'ar']) {
    const t = src(`_locales/${lang}/messages.json`);
    assert.ok(t.name.message.length <= 75 && t.description.message.length <= 132, lang);
    for (const [, key] of JSON.stringify(m).matchAll(/__MSG_(\w+)__/g)) assert.ok(t[key]?.message, `${lang}: ${key}`);
  }
  for (const [size, file] of Object.entries(m.icons)) {
    const png = readFileSync(path.join(here, '../src', file));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [Number(size), Number(size)], file);
  }
  const { filesIn, zip } = await import('../zip.mjs');
  assert.deepEqual(zip(filesIn(path.join(here, '../src/_locales'))), zip(filesIn(path.join(here, '../src/_locales'))));
  assert.ok(existsSync(path.join(here, '../store/listing.md')));
});

test('the popup has a message, in both languages, for every reason Chrome can give', async () => {
  const { readFileSync } = await import('node:fs');
  const src = (f) => readFileSync(path.join(here, '../src', f), 'utf8');
  const used = [...new Set([...src('popup.ts').matchAll(/t\('(err\w+)'/g)].map((m) => m[1]))];
  assert.ok(used.includes('errCert') && used.includes('errDns'));
  for (const key of used) assert.equal(src('shared.ts').split(`  ${key}: '`).length, 3, `${key} in English and Arabic`);
  assert.ok(JSON.parse(src('manifest.json')).permissions.includes('webRequest'), 'needed to learn the reason');
});

test('a timeout sends people to another DNS, never to 1.1.1.1', async () => {
  const { readFileSync } = await import('node:fs');
  const text = readFileSync(path.join(here, '../src/shared.ts'), 'utf8');
  const all = (key) => [...text.matchAll(new RegExp(`  ${key}: '(.*)',`, 'g'))].map((m) => m[1]);
  assert.equal(all('errTimeout').length, 2);
  for (const s of all('errTimeout')) assert.match(s, /Google \(Public DNS\)/);
  for (const s of all('errDns')) assert.ok(s.includes('8.8.8.8') && !s.includes('1.1.1.1'), s);
});

test('one dropped connection does not stop a sign-in', async () => {
  const front = await flakyFront((req, res, n) => n === 1 && (req.socket.destroy(), true));
  await assert.rejects(signInAt(front.url), /^Error: invalid_credentials$/, 'the server was reached');
  assert.deepEqual(front.seen, ['/api/auth/prelogin', '/api/auth/prelogin', '/api/auth/login']);
  front.close();
});

test('the sign-in itself is never sent twice', async () => {
  const front = await flakyFront((req) => req.url === '/api/auth/login' && (req.socket.destroy(), true));
  await assert.rejects(signInAt(front.url), /^Error: offline$/);
  assert.equal(front.seen.filter((u) => u === '/api/auth/login').length, 1);
  front.close();
});

test('each reason for a failed sign-in has its own code', async () => {
  const down = await flakyFront((req, res) => page502(res, 530));
  await assert.rejects(signInAt(down.url), /^Error: server_down$/, 'the tunnel is down');
  down.close();
  const blocked = await flakyFront((req, res) => page502(res, 403));
  await assert.rejects(signInAt(blocked.url), /^Error: http_403$/, 'an answer from something in between');
  assert.equal(blocked.seen.length, 1, 'a refusal is not repeated');
  blocked.close();
  await assert.rejects(signInAt(blocked.url), /^Error: offline$/, 'nothing answers at that address');
  Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
  try {
    await assert.rejects(signInAt(blocked.url), /^Error: offline_device$/);
  } finally {
    delete navigator.onLine;
  }
});

test('sign in from the popup', async () => {
  assert.equal((await call({ type: 'status' }, popup)).configured, false);
  await call({ type: 'login', serverUrl: baseUrl, email: 'ME@example.test', password: MASTER }, popup);
  const s = await call({ type: 'status' }, popup);
  assert.equal(s.unlocked, true);
  assert.equal(s.vaultUrl, `${baseUrl}/k7m2x9q4/`, 'the server tells a signed-in account where its vault opens');
  const stored = await chrome.storage.local.get(null);
  assert.equal(JSON.stringify(stored).includes(MASTER), false, 'master password is never stored');
});

test('every entry with the same username at the address is offered', async () => {
  const m = await call({ type: 'matches' }, page(1, 'http://192.168.1.1/login.html'));
  assert.deepEqual(m.map((e) => e.label).sort(), ['Clinic', 'Home']);
  assert.equal((await call({ type: 'matches' }, page(1, 'http://192.168.1.1:8080/'))).length, 0, 'other port = other device');
  const web = await call({ type: 'matches' }, page(2, 'https://www.example.com/signin'));
  assert.deepEqual(web.map((e) => e.id), [ids.google]);
});

test('passwords go only to a page at the entry’s own address', async () => {
  const creds = await call({ type: 'fill', id: ids.clinic }, page(1, 'http://192.168.1.1/'));
  assert.equal(creds.password, 'Clinic#1');
  assert.equal(await call({ type: 'fill', id: ids.clinic }, page(3, 'https://evil.example.org/')), null);
  assert.equal(await call({ type: 'secret', id: ids.clinic }, page(1, 'http://192.168.1.1/')), null, 'pages cannot read secrets directly');
  assert.equal(await call({ type: 'search', q: 'router' }, page(1, 'http://192.168.1.1/')), null);
});

test('an app’s password is never offered or filled on a site with a name like the app’s', async () => {
  for (const url of ['https://realbank.app/login', 'https://www.realbank.app/', 'https://com.realbank.app/login', 'https://shop.app/']) {
    assert.deepEqual(await call({ type: 'matches' }, page(30, url)), [], url);
    for (const id of [ids.phoneApp, ids.googleApp, ids.iosApp, ids.both]) {
      assert.equal(await call({ type: 'fill', id }, page(30, url)), null, url);
    }
  }
  tabs[30] = { id: 30, url: 'https://realbank.app/login' };
  sent.length = 0;
  assert.equal(await call({ type: 'fillTab', id: ids.googleApp, tabId: 30 }, popup), false, 'nor from the popup');
  assert.deepEqual(sent, []);

  // The same username and password typed on that site is a login of its own, and the app's entry stays as it is.
  const site = page(30, 'https://realbank.app/login');
  await call({ type: 'capture', url: site.url, username: 'sara', password: 'App#5' }, site);
  assert.deepEqual((await call({ type: 'pendingSave' }, site)).same, []);
  await assert.rejects(call({ type: 'commitSave', mode: 'update', id: ids.phoneApp }, site), /bad-target/);
  await call({ type: 'dismissSave' }, site);

  // An entry that has a website too still fills there, and the popup's search still finds the apps.
  assert.deepEqual((await call({ type: 'matches' }, page(30, 'https://sarashop.example/in'))).map((m) => [m.id, m.exact]), [[ids.both, true]]);
  assert.equal((await call({ type: 'fill', id: ids.both }, page(30, 'https://sarashop.example/in'))).password, 'Shop#8');
  assert.equal((await call({ type: 'search', q: 'realbank' }, popup)).length, 3);
});

test('a protected entry needs the master password before its password leaves', async () => {
  const [m] = await call({ type: 'matches' }, page(42, 'https://mybank.example/login'));
  assert.equal(m.protected, true, 'the popup and the page can show it as protected');
  assert.equal(await call({ type: 'fill', id: ids.bank }, page(42, 'https://mybank.example/login')), null, 'the page never fills it');
  await assert.rejects(call({ type: 'secret', id: ids.bank }, popup), /master_required/);
  await assert.rejects(call({ type: 'secret', id: ids.bank, master: 'nope' }, popup), /master_wrong/);
  assert.equal((await call({ type: 'secret', id: ids.bank, master: MASTER }, popup)).password, 'Bank#4');
  tabs[42] = { id: 42, url: 'https://mybank.example/login' };
  await assert.rejects(call({ type: 'fillTab', id: ids.bank, tabId: 42 }, popup), /master_required/);
  const before = sent.length;
  assert.equal(await call({ type: 'fillTab', id: ids.bank, tabId: 42, master: MASTER }, popup), true);
  assert.equal(sent.at(-1).msg.creds.password, 'Bank#4');
  assert.equal(sent.length, before + 1);
  assert.equal((await call({ type: 'secret', id: ids.clinic }, popup)).password, 'Clinic#1', 'other entries need nothing extra');
});

test('a new password with an existing username is saved as a NEW entry by default', async () => {
  assert.equal(await call({ type: 'capture', url: 'http://192.168.1.1/', username: 'admin', password: 'Clinic#1' }, page(1, 'http://192.168.1.1/')), null, 'known password: no prompt');
  assert.equal(await call({ type: 'capture', url: 'http://192.168.1.1/', username: 'admin', password: 'Pharma#4' }, page(1, 'http://192.168.1.1/')), true);
  const p = await call({ type: 'pendingSave' }, page(1, 'http://192.168.1.1/'));
  assert.equal(p.same.length, 2);
  assert.equal(p.defaultUpdateId, null);
  await call({ type: 'commitSave', mode: 'new', title: 'Router', label: 'Pharmacy' }, page(1, 'http://192.168.1.1/'));
  const m = await call({ type: 'matches' }, page(1, 'http://192.168.1.1/'));
  assert.deepEqual(m.map((e) => e.label).sort(), ['Clinic', 'Home', 'Pharmacy']);
  const creds = await Promise.all(m.map((e) => call({ type: 'fill', id: e.id }, page(1, 'http://192.168.1.1/'))));
  assert.deepEqual(creds.map((c) => c.password).sort(), ['Clinic#1', 'Home#2', 'Pharma#4']);
});

test('after filling an entry, a changed password updates exactly that entry', async () => {
  await call({ type: 'capture', url: 'http://192.168.1.1/', username: 'admin', password: 'Home#NEW', filledId: ids.home }, page(1, 'http://192.168.1.1/'));
  const p = await call({ type: 'pendingSave' }, page(1, 'http://192.168.1.1/'));
  assert.equal(p.defaultUpdateId, ids.home);
  await call({ type: 'commitSave', mode: 'update', id: ids.home }, page(1, 'http://192.168.1.1/'));
  assert.equal((await call({ type: 'fill', id: ids.home }, page(1, 'http://192.168.1.1/'))).password, 'Home#NEW');
  assert.equal((await call({ type: 'fill', id: ids.clinic }, page(1, 'http://192.168.1.1/'))).password, 'Clinic#1', 'other routers untouched');
});

test('a page cannot update an entry that belongs to another address', async () => {
  await call({ type: 'capture', url: 'http://192.168.1.1/', username: 'me', password: 'steal' }, page(1, 'http://192.168.1.1/'));
  await assert.rejects(call({ type: 'commitSave', mode: 'update', id: ids.google }, page(1, 'http://192.168.1.1/')), /bad-target/);
});

test('lock, wrong unlock, unlock', async () => {
  await call({ type: 'lock' }, popup);
  assert.equal(await call({ type: 'matches' }, page(1, 'http://192.168.1.1/')), null);
  await assert.rejects(call({ type: 'unlock', password: 'nope' }, popup));
  await call({ type: 'unlock', password: MASTER }, popup);
  assert.equal((await call({ type: 'matches' }, page(1, 'http://192.168.1.1/'))).length, 3);
});

test('a login typed while the vault is locked is kept, survives a worker restart, and is offered after unlock', async () => {
  const shop = page(4, 'https://shop.example.net/login');
  await call({ type: 'lock' }, popup);
  assert.equal(await call({ type: 'capture', url: shop.url, username: 'clerk', password: 'Shop#5' }, shop), true);

  const locked = await call({ type: 'pendingSave' }, shop);
  assert.equal(locked.locked, true);
  assert.equal(locked.username, 'clerk');
  assert.equal(locked.host, 'shop.example.net');
  assert.equal(JSON.stringify(locked).includes('Shop#5'), false, 'the page never gets the password back');

  // Chrome stops an idle service worker; a fresh one must still have the login.
  await import(pathToFileURL(path.join(tmp, 'background.js')).href + '?restart');
  sent.length = 0;
  await call({ type: 'unlock', password: MASTER }, popup);
  assert.deepEqual(sent, [{ tabId: 4, msg: { type: 'checkPending' } }], 'the page is told to show its save bar');

  const open = await call({ type: 'pendingSave' }, shop);
  assert.equal(open.locked, undefined);
  assert.deepEqual(open.same, []);
  await call({ type: 'commitSave', mode: 'new', title: 'Shop' }, shop);
  const m = await call({ type: 'matches' }, shop);
  assert.deepEqual(m.map((e) => e.username), ['clerk']);
  assert.equal((await call({ type: 'fill', id: m[0].id }, shop)).password, 'Shop#5');
});

test('a waiting login that is already saved is not offered after unlock', async () => {
  const router = page(5, 'http://192.168.1.1/');
  await call({ type: 'lock' }, popup);
  assert.equal(await call({ type: 'capture', url: router.url, username: 'admin', password: 'Clinic#1' }, router), true);
  await call({ type: 'unlock', password: MASTER }, popup);
  assert.equal(await call({ type: 'pendingSave' }, router), null);
});

test('the popup can save the login typed in its tab; other pages cannot see it', async () => {
  const cam = page(6, 'http://10.0.0.5/');
  assert.equal(await call({ type: 'capture', url: cam.url, username: 'viewer', password: 'Cam#6' }, cam), true);
  assert.equal(await call({ type: 'pendingSave', tabId: 6 }, page(7, 'https://evil.example.org/')), null, 'a page gets only its own tab');
  const p = await call({ type: 'pendingSave', tabId: 6 }, popup);
  assert.equal(p.username, 'viewer');
  sent.length = 0;
  await call({ type: 'commitSave', mode: 'new', title: 'Camera', label: 'Gate', tabId: 6 }, popup);
  assert.deepEqual(sent, [{ tabId: 6, msg: { type: 'checkPending' } }], 'the page closes its bar');
  assert.equal(await call({ type: 'pendingSave', tabId: 6 }, popup), null);
  const m = await call({ type: 'matches' }, cam);
  assert.deepEqual(m.map((e) => [e.title, e.label, e.type]), [['Camera', 'Gate', 'device']]);
});

test('signed out: the login is kept and the page asks to sign in', async () => {
  const shop = page(8, 'https://shop.example.net/');
  const { token, kdf, protectedKey } = await chrome.storage.local.get(['token', 'kdf', 'protectedKey']);
  await call({ type: 'lock' }, popup);
  await chrome.storage.local.remove(['protectedKey']);
  assert.equal(await call({ type: 'capture', url: shop.url, username: 'x', password: 'Signed-out#1' }, shop), true);
  const p = await call({ type: 'pendingSave' }, shop);
  assert.equal(p.locked, true);
  assert.equal(p.signedOut, true);
  await chrome.storage.local.set({ token, kdf, protectedKey });
  assert.equal((await call({ type: 'pendingSave' }, shop)).signedOut, undefined, 'signed in but locked');
  await call({ type: 'unlock', password: MASTER }, popup);
  assert.equal((await call({ type: 'pendingSave' }, shop)).locked, undefined);
  await call({ type: 'dismissSave' }, shop);
  assert.equal(await call({ type: 'pendingSave' }, shop), null);
});

test('a login form in a frame asks the top page to show the save bar', async () => {
  sent.length = 0;
  await call({ type: 'checkTop' }, page(9, 'https://login.example.net/frame', 3));
  assert.deepEqual(sent, [{ tabId: 9, msg: { type: 'checkPending' } }]);
});

test('"Add a login for this site" in the popup saves for the tab’s own address', async () => {
  tabs[10] = { id: 10, url: 'https://erp.example.org/login?next=/' };
  await call({ type: 'addEntry', tabId: 10, username: ' boss ', password: 'Erp#7', title: 'ERP', label: 'HQ' }, popup);
  const m = await call({ type: 'matches' }, page(10, 'https://erp.example.org/'));
  assert.deepEqual(m.map((e) => [e.title, e.label, e.username, e.place]), [['ERP', 'HQ', 'boss', 'https://erp.example.org']]);
  assert.equal(await call({ type: 'addEntry', tabId: 10, username: 'a', password: 'b', title: 'x', label: '' }, page(10, 'https://erp.example.org/')), null, 'pages cannot add entries');
});

test('WhatsApp code: the popup asks for it once, then this browser is trusted', async () => {
  // Turn the code on for the account, the way the web app's settings do.
  const { token } = await chrome.storage.local.get('token');
  h.setBaseUrl(baseUrl);
  h.setToken(token);
  const { challenge } = await h.api.addPhone('01012345678');
  await h.api.verifyPhone(challenge, gw.state.lastCode);

  await call({ type: 'logout' }, popup);
  const ch = await call({ type: 'login', serverUrl: baseUrl, email: 'me@example.test', password: MASTER }, popup);
  assert.equal(ch.otpRequired, true);
  assert.match(ch.phoneHint, /678$/);
  assert.equal((await call({ type: 'status' }, popup)).unlocked, false, 'no access before the code');

  const otpMsg = (code, trust) => ({ type: 'loginOtp', serverUrl: baseUrl, email: 'me@example.test', password: MASTER, challenge: ch.challenge, code, trust });
  const wrong = gw.state.lastCode === '000000' ? '111111' : '000000';
  await assert.rejects(call(otpMsg(wrong, true), popup), /otp_wrong/);
  await call(otpMsg(gw.state.lastCode, true), popup);
  assert.equal((await call({ type: 'status' }, popup)).unlocked, true);
  assert.equal((await call({ type: 'matches' }, page(1, 'http://192.168.1.1/'))).length, 3);
  const stored = await chrome.storage.local.get(null);
  assert.equal(JSON.stringify(stored).includes(MASTER), false, 'master password is never stored');

  // Trusted browser: the next sign-in needs no code.
  const sentBefore = gw.state.sent.length;
  await call({ type: 'logout' }, popup);
  assert.equal(await call({ type: 'login', serverUrl: baseUrl, email: 'me@example.test', password: MASTER }, popup), true);
  assert.equal(gw.state.sent.length, sentBefore, 'no WhatsApp message sent');
});

test('a page gets a new password at the length and symbols asked for, only while the vault is open', async () => {
  const signUp = page(70, 'https://new-shop.example/register');
  const s = await call({ type: 'suggest', length: 24, symbols: true }, signUp);
  assert.equal(s.master, false);
  assert.equal(s.password.length, 24);
  assert.match(s.password, /[^A-Za-z0-9]/);
  const plain = await call({ type: 'suggest', length: 12, symbols: false }, signUp);
  assert.match(plain.password, /^[A-Za-z0-9]{12}$/);
  assert.notEqual((await call({ type: 'suggest', length: 24, symbols: true }, signUp)).password, s.password);
  // A page can't ask for something silly.
  assert.equal((await call({ type: 'suggest', length: 1e9, symbols: true }, signUp)).password.length, 64);
  assert.equal((await call({ type: 'suggest', length: 'x', symbols: true }, signUp)).password.length, 20);

  // On Darwish Pass itself it is a master password: words, and the page is told it isn't saved.
  const own = await call({ type: 'suggest', length: 20, symbols: true }, page(71, `${baseUrl}/join/`));
  assert.equal(own.master, true);
  assert.equal(own.password.split('-').length, 5);

  await call({ type: 'lock' }, popup);
  assert.equal(await call({ type: 'suggest', length: 20, symbols: true }, signUp), null);
  await call({ type: 'unlock', password: MASTER }, popup);
});

test('a password made here is offered for saving even where the user said "Don’t ask again"', async () => {
  const site = 'https://silent-shop.example/register';
  const tab = page(72, site);
  await call({ type: 'capture', url: site, username: 'me', password: 'Old#1' }, tab);
  await call({ type: 'neverSave' }, tab);
  assert.equal(await call({ type: 'capture', url: site, username: 'me', password: 'Typed#1' }, tab), null, 'a typed one still isn’t');
  assert.equal(await call({ type: 'capture', url: site, username: 'me', password: 'Made#1', generated: true }, tab), true);
  assert.equal((await call({ type: 'pendingSave' }, tab)).username, 'me');
  await call({ type: 'dismissSave' }, tab);
  await call({ type: 'askAgain', site: 'silent-shop.example' }, popup);
  // The master password stays out, wherever it came from.
  assert.equal(await call({ type: 'capture', url: `${baseUrl}/join/`, username: 'me@example.test', password: 'Five-Words', generated: true }, page(73, `${baseUrl}/join/`)), null);
});

test('never offers to save the Darwish Pass master password', async () => {
  // The vault's own pages, signed in or not: what is typed there is the master password.
  assert.equal(await call({ type: 'capture', url: `${baseUrl}/app/`, username: 'me@example.test', password: MASTER }, page(61, `${baseUrl}/app/`)), null);
  assert.equal(await call({ type: 'pendingSave' }, page(61, `${baseUrl}/app/`)), null);
  const stored = await chrome.storage.session.get(null);
  assert.equal(JSON.stringify(stored).includes(MASTER), false, 'not even waiting in the session');
});

test('"Don’t ask again" stops offers on that site until "Ask again" in the popup', async () => {
  const site = 'https://quiet-shop.example/login';
  const tab = page(62, site);
  assert.equal(await call({ type: 'capture', url: site, username: 'me', password: 'Shop#1' }, tab), true);
  assert.equal(await call({ type: 'neverSave' }, tab), 'quiet-shop.example');
  assert.equal(await call({ type: 'pendingSave' }, tab), null, 'the waiting login is dropped');
  assert.equal(await call({ type: 'capture', url: site, username: 'me', password: 'Shop#2' }, tab), null, 'not asked again');
  assert.equal(await call({ type: 'pendingSave' }, tab), null);

  // Other sites still ask; a page can't read or change the list.
  assert.equal(await call({ type: 'capture', url: 'https://other-shop.example/', username: 'me', password: 'O#1' }, page(63, 'https://other-shop.example/')), true);
  assert.equal(await call({ type: 'saveOffers', url: site }, tab), null);
  assert.equal(await call({ type: 'askAgain', site: 'quiet-shop.example' }, tab), null);

  assert.deepEqual(await call({ type: 'saveOffers', url: site }, popup), { site: 'quiet-shop.example', off: true });
  assert.equal(await call({ type: 'askAgain', site: 'quiet-shop.example' }, popup), true);
  assert.deepEqual(await call({ type: 'saveOffers', url: site }, popup), { site: 'quiet-shop.example', off: false });
  assert.equal(await call({ type: 'capture', url: site, username: 'me', password: 'Shop#3' }, tab), true, 'asks again');

  // The list stays after signing out (it is about sites, not the account).
  await call({ type: 'neverSave' }, tab);
  await call({ type: 'logout' }, popup);
  assert.deepEqual((await chrome.storage.local.get('neverSave')).neverSave, ['quiet-shop.example']);
});
