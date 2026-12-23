// Trusted family: a card that opens the vault, to read, only after asking, waiting, and no refusal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { fakeGateway } from './fakes.js';

const DAY = 86_400_000;
const START = Date.UTC(2026, 11, 23, 9);
const key = () => randomBytes(32).toString('base64');
const blob = (s) => `v1.${Buffer.from('iv-iv-iv-iv-').toString('base64')}.${Buffer.from(s).toString('base64')}`;

/** A server whose clock the test moves, and an account with two entries, a folder and settings. */
async function setup(t, { phone = true, dbFile = ':memory:' } = {}) {
  t.mock.timers.enable({ apis: ['Date'], now: START });
  const gw = await fakeGateway();
  const app = buildApp(loadConfig({
    dbFile, secret: 'test-secret', logger: false, webDist: '', siteDir: '',
    otpUrl: gw.url, otpApiKey: gw.apiKey, licensorProduct: '', publicUrl: 'https://pass.example.test',
  }));
  t.after(() => {
    app.close();
    gw.close();
  });
  const call = async (method, url, payload, token) => {
    const r = await app.inject({ method, url, payload, headers: token ? { authorization: `Bearer ${token}` } : {} });
    return { status: r.statusCode, body: r.json() };
  };
  const register = async (email) => {
    const authKey = key();
    const kdf = { alg: 'argon2id', memory: 65536, iterations: 3, parallelism: 1, salt: randomBytes(16).toString('base64') };
    const r = await call('POST', '/api/auth/register', { email, name: '', kdf, authKey, protectedKey: blob('vk'), recoveryAuthKey: key(), recoveryKey: blob('rk') });
    assert.equal(r.status, 200);
    return { authKey, token: r.body.token };
  };
  const owner = await register('mona@example.test');
  if (phone) {
    const s = await call('POST', '/api/account/phone', { phone: '01012345678', lang: 'en' }, owner.token);
    assert.equal((await call('POST', '/api/account/phone/verify', { challenge: s.body.challenge, code: gw.state.lastCode }, owner.token)).status, 200);
  }
  for (const [kind, id] of [['item', 'a'], ['item', 'b'], ['folder', 'f'], ['settings', 'main']]) {
    assert.equal((await call('PUT', `/api/records/${kind}/${id}`, { data: blob(kind + id), baseRevision: 0 }, owner.token)).status, 200);
  }
  const add = async (waitDays = 3, over = {}) => {
    const codeKey = key();
    const r = await call('POST', '/api/family', { authKey: owner.authKey, codeKey, protectedKey: blob('wrapped'), meta: blob('Ahmed'), waitDays, ...over }, owner.token);
    return { codeKey, status: r.status, body: r.body, id: r.body.family?.at(-1).id };
  };
  await app.alertsSettled();
  gw.state.messages.length = 0;
  return {
    app, gw, call, owner, add, register,
    ask: (codeKey) => call('POST', '/api/family/ask', { codeKey }),
    look: (codeKey) => call('POST', '/api/family/look', { codeKey }),
    open: (codeKey) => call('POST', '/api/family/open', { codeKey }),
    pass: (ms) => t.mock.timers.tick(ms),
    told: async () => {
      await app.alertsSettled();
      return gw.state.messages.map((m) => m.text);
    },
  };
}
const stopLink = (text) => /https:\/\/pass\.example\.test\/r\/#f\.(\S+)/.exec(text)?.[1];

test('family: the vault opens only after asking and the whole wait, and only to read', async (t) => {
  const s = await setup(t);
  const { codeKey, status, body } = await s.add(3);
  assert.equal(status, 200);
  assert.equal(body.family[0].waitDays, 3);
  assert.equal(body.family[0].requestedAt, null);

  // The card alone opens nothing, however long it lies in a drawer.
  s.pass(400 * DAY);
  assert.equal((await s.open(codeKey)).body.error, 'family_not_open');
  const look = await s.look(codeKey);
  assert.deepEqual([look.body.state, look.body.waitDays, look.body.owner], ['closed', 3, 'mo•••@example.test']);
  assert.deepEqual(await s.told(), [], 'looking tells nobody and starts nothing');

  const asked = await s.ask(codeKey);
  assert.equal(asked.body.state, 'waiting');
  const at = asked.body.opensAt;
  assert.equal(at, START + 403 * DAY);
  s.pass(DAY);
  assert.equal((await s.ask(codeKey)).body.opensAt, at, 'asking again does not move the date');
  s.pass(2 * DAY - 1);
  for (const r of [await s.open(codeKey), await s.look(codeKey)]) assert.ok(!JSON.stringify(r.body).includes('v1.'), 'nothing of the vault before the date');
  assert.equal((await s.open(codeKey)).status, 403);
  s.pass(1);
  const open = await s.open(codeKey);
  assert.equal(open.status, 200);
  assert.equal(open.body.protectedKey, blob('wrapped'));
  assert.deepEqual(open.body.records.map((r) => r.kind + r.id).sort(), ['folderf', 'itema', 'itemb'], 'entries and folders, no settings');
  assert.equal(open.body.token, undefined, 'no session: there is nothing to write with');
  assert.equal((await s.open(codeKey)).status, 200, 'it stays open for them');
});

test('family: the owner is told at once, every day, and when it opens; the link refuses', async (t) => {
  const s = await setup(t);
  const { codeKey } = await s.add(3);
  await s.ask(codeKey);
  await s.ask(codeKey);
  let sent = await s.told();
  assert.equal(sent.length, 1, 'one message for one request');
  assert.match(sent[0], /asked to open your vault/);
  assert.match(sent[0], /26 December 2026/, 'and when it opens');
  const link = stopLink(sent[0]);
  assert.ok(link);

  await s.app.familyRemind();
  assert.equal((await s.told()).length, 1, 'not twice in a day');
  s.pass(DAY);
  await s.app.familyRemind();
  await s.app.familyRemind();
  s.pass(DAY);
  await s.app.familyRemind();
  sent = await s.told();
  assert.equal(sent.length, 3, 'once on each day of the wait');
  assert.equal(new Set(sent.map(stopLink)).size, 1);

  // Looking at the link changes nothing (previews); pressing refuse does.
  assert.equal((await s.call('GET', `/api/family/stop/${link}`)).status, 200);
  assert.equal((await s.look(codeKey)).body.state, 'waiting');
  assert.equal((await s.call('POST', `/api/family/stop/${link}`)).status, 200);
  const after = await s.look(codeKey);
  assert.equal(after.body.state, 'closed');
  assert.ok(after.body.refusedAt);
  s.pass(DAY - 1);
  assert.equal((await s.ask(codeKey)).body.error, 'family_refused', 'not again at once');
  assert.equal((await s.call('POST', `/api/family/stop/${link}`)).status, 404, 'the link was for that request');
  s.pass(1);
  assert.equal((await s.ask(codeKey)).body.state, 'waiting', 'the wait starts over the next day');

  s.pass(3 * DAY);
  await s.app.familyRemind();
  const before = (await s.told()).length;
  assert.equal((await s.open(codeKey)).status, 200);
  await s.open(codeKey);
  sent = await s.told();
  assert.equal(sent.length, before + 1);
  assert.match(sent.at(-1), /your vault was opened/);
  // Even then the owner can close it.
  assert.equal((await s.call('POST', `/api/family/stop/${stopLink(sent.at(-1))}`)).status, 200);
  assert.equal((await s.open(codeKey)).status, 403);
});

test('family: a message the gateway refused is sent later; the alerts switch does not silence it', async (t) => {
  const s = await setup(t);
  await s.call('POST', '/api/account/alerts', { on: false }, s.owner.token);
  const { codeKey } = await s.add(7);
  s.gw.state.messagesAllowed = false;
  await s.ask(codeKey);
  assert.equal((await s.told()).length, 0);
  s.gw.state.messagesAllowed = true;
  await s.app.familyRemind();
  assert.equal((await s.told()).length, 1);
});

test('family: adding needs the master password; owners see and touch only their own', async (t) => {
  const s = await setup(t);
  assert.equal((await s.add(3, { authKey: key() })).status, 403);
  assert.equal((await s.add(2)).body.error, 'invalid_wait');
  assert.equal((await s.add(3, { protectedKey: 'plain' })).status, 400);
  const one = await s.add(1);
  const two = await s.add(30);
  await s.ask(one.codeKey);

  const other = await s.register('other@example.test');
  assert.equal((await s.call('POST', `/api/family/${one.id}/refuse`, {}, other.token)).status, 404);
  assert.equal((await s.call('DELETE', `/api/family/${one.id}`, undefined, other.token)).status, 404);
  assert.deepEqual((await s.call('GET', '/api/sync', undefined, other.token)).body.family, []);
  assert.equal((await s.call('POST', '/api/family', {})).status, 401);

  const sync = await s.call('GET', '/api/sync', undefined, s.owner.token);
  assert.deepEqual(sync.body.family.map((f) => [f.id, Boolean(f.requestedAt)]), [[one.id, true], [two.id, false]]);
  assert.ok(!JSON.stringify(sync.body.family).includes(one.codeKey));
  const refused = await s.call('POST', `/api/family/${one.id}/refuse`, {}, s.owner.token);
  assert.equal(refused.body.family[0].requestedAt, null);

  // A removed card, and one from a deleted account, open nothing.
  assert.equal((await s.call('DELETE', `/api/family/${one.id}`, undefined, s.owner.token)).body.family.length, 1);
  assert.equal((await s.look(one.codeKey)).status, 404);
  await s.ask(two.codeKey);
  s.pass(29 * DAY);
  const login = await s.call('POST', '/api/account/delete', { authKey: s.owner.authKey }, s.owner.token);
  assert.equal(login.status, 200);
  s.pass(DAY);
  assert.equal((await s.open(two.codeKey)).status, 404);
});

test('family: codes and links cannot be guessed at speed or bent', async (t) => {
  const s = await setup(t);
  const { codeKey, id } = await s.add(1);
  await s.ask(codeKey);
  const link = stopLink((await s.told())[0]);
  for (const bad of ['x', id, `${id}.${'A'.repeat(43)}`, link.slice(0, -1), `${link}A`]) {
    assert.equal((await s.call('POST', `/api/family/stop/${bad}`)).status, 404, bad);
  }
  assert.equal((await s.look(codeKey)).body.state, 'waiting');
  assert.equal((await s.look('short')).status, 400);
  let last;
  for (let i = 0; i < 40; i++) last = await s.look(key());
  assert.equal(last.status, 429);
  for (let i = 0; i < 9; i++) await s.add(1);
  assert.equal((await s.add(1)).status, 429, 'the master password check is limited too');
});

test('family: without a WhatsApp number the request still shows in the vault', async (t) => {
  const s = await setup(t, { phone: false });
  const { codeKey } = await s.add(1);
  assert.equal((await s.ask(codeKey)).body.state, 'waiting');
  assert.deepEqual(await s.told(), []);
  assert.ok((await s.call('GET', '/api/sync', undefined, s.owner.token)).body.family[0].requestedAt);
});

test('family: a server that stops while telling the owner still remembers that it told them', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'dpm-family-'));
  const s = await setup(t, { dbFile: path.join(dir, 'f.db') });
  const { codeKey, id } = await s.add(3);
  await s.ask(codeKey);
  await s.app.close(); // the message is still on its way
  assert.equal(s.gw.state.messages.length, 1);
  const db = new DatabaseSync(path.join(dir, 'f.db'));
  assert.equal(db.prepare('SELECT told FROM family WHERE id = ?').get(id).told, 'asked-0');
  db.close();
  rmSync(dir, { recursive: true, force: true });
});
