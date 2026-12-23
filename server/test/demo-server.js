// Runs the app against the fake WhatsApp gateway and licensor, to try the sign-in code and
// subscription screens by hand. Data lives in a temporary file, emptied at every start.
// The first account created is the owner: it gets the dashboard, filled with made-up customers.
//   node server/test/demo-server.js [port]
// Control port (port + 1), for flipping the fake licence server:
//   /code  last WhatsApp code     /expire  trial ends     /renew  trial back
//   /down  licensor outage        /up      licensor back
//   /approve  approve the newest activation request (1 year)    /reject  reject it
import { createServer } from 'node:http';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDb } from '../src/db.js';
import { fakeGateway, fakeLicensor } from './fakes.js';

const port = Number(process.argv[2] ?? 3062);
const gw = await fakeGateway({ log: true });
const lic = await fakeLicensor({ log: true, keys: { 'DEMO-1234-5678': { expiresAt: Date.now() + 365 * 86_400_000 } } });
const dbFile = path.join(tmpdir(), `darwish-pass-demo-${port}.db`);
for (const end of ['', '-wal', '-shm']) rmSync(dbFile + end, { force: true });
const config = loadConfig({
  dbFile,
  secret: 'demo-only',
  logger: false,
  adminIds: [],
  vaultPath: process.env.VAULT_PATH ?? 'demo-k7m2x9',
  otpUrl: gw.url,
  otpApiKey: gw.apiKey,
  licensorUrl: lic.url,
  licensorProduct: lic.productId,
  subscribeUrl: 'https://darwish-tech.com/',
});
seedCustomers(dbFile);
const app = buildApp(config);
app.addHook('onSend', async (req, reply, payload) => {
  if (req.url === '/api/auth/register' && reply.statusCode === 200 && !config.adminIds.length) config.adminIds.push(JSON.parse(payload).user.id);
  return payload;
});
await app.listen({ port, host: '127.0.0.1' });

const actions = {
  '/code': () => gw.state.lastCode ?? '',
  '/message': () => gw.state.messages.at(-1)?.text ?? '',
  '/messages-off': () => ((gw.state.messagesAllowed = false), 'general messages refused'),
  '/messages-on': () => ((gw.state.messagesAllowed = true), 'general messages allowed'),
  '/expire': () => ((lic.state.trialExpired = true), 'trial ended'),
  '/renew': () => ((lic.state.trialExpired = false), 'trial back'),
  '/down': () => ((lic.state.down = true), 'licensor down'),
  '/up': () => ((lic.state.down = false), 'licensor up'),
  '/approve': () => lic.approve() ?? 'no pending request',
  '/reject': () => (lic.reject() ? 'rejected' : 'no pending request'),
  '/requests': () => JSON.stringify(lic.state.requests),
};
createServer((req, res) => res.end(String(actions[req.url]?.() ?? 'unknown'))).listen(port + 1, '127.0.0.1');
console.log(`Demo: http://localhost:${port}${config.vaultPath}  (control: http://127.0.0.1:${port + 1}/code)`);
console.log('Licence key that works: DEMO-1234-5678');

/** Made-up customers in every state, and a month of downloads. Nobody can sign in to these accounts. */
function seedCustomers(file) {
  const db = openDb(file);
  const now = Date.now();
  const day = 86_400_000;
  const user = db.prepare(
    `INSERT INTO users (id, email, name, kdf, auth_hash, protected_key, created_at, updated_at, phone, otp_enabled, license_key, sub_state, sub_until, sub_checked_at, license_req_id, license_req_state)
     VALUES (?, ?, ?, '{}', '-', '-', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const session = db.prepare('INSERT INTO sessions (id, user_id, token_hash, device, ip, created_at, last_seen, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const record = db.prepare("INSERT INTO records (user_id, kind, id, data, revision, updated_at) VALUES (?, 'item', ?, 'v1.-', 1, ?)");
  // name, e-mail, phone, joined (days ago), last seen (hours ago), state, ends in (days), entries, devices
  const people = [
    ['أحمد سمير', 'ahmed.samir@example.test', '+201000000001', 2, 1, 'trial', 12, 34, ['Chrome · Windows (extension)', 'Darwish Pass · Android']],
    ['Mona Adel', 'mona@example.test', '+201000000002', 9, 30, 'trial', 5, 210, ['Edge · Windows']],
    ['شركة النيل للمقاولات والتوريدات العمومية', 'accounts.department@nile-contracting.example.test', '+201000000003', 80, 4, 'active', 285, 612, ['Chrome · Windows', 'Chrome · Windows (extension)', 'Darwish Pass · Android', 'Safari · iOS (app)']],
    ['Karim', 'karim@example.test', null, 40, null, 'expired', -26, 8, []],
    ['', 'no.name@example.test', null, 21, 24 * 11, 'trial', -7, 0, ['Firefox · Linux']],
    ['سارة محمود', 'sara@example.test', '+201000000006', 130, 24 * 5, 'active', null, 97, ['Chrome · Android (app)']],
  ];
  people.forEach(([name, email, phone, joined, seen, state, ends, entries, devices], i) => {
    const id = `demo-${i}`;
    const at = now - joined * day;
    user.run(id, email, name, at, at, phone, phone ? 1 : 0, state === 'active' ? 'DEMO' : null, state, ends === null ? null : now + ends * day, now, i + 1, state === 'active' ? 'approved' : 'pending');
    devices.forEach((d, j) => session.run(`${id}-${j}`, id, `${id}-${j}`, d, '', at, now - (seen + j * 20) * 3_600_000, now + 20 * day));
    for (let j = 0; j < entries; j++) record.run(id, `e${j}`, at);
  });
  const dl = db.prepare('INSERT INTO downloads (day, name, version, n) VALUES (?, ?, ?, ?)');
  for (let d = 45; d >= 0; d -= 3) {
    const date = new Date(now - d * day).toISOString().slice(0, 10);
    dl.run(date, 'android', d > 20 ? '0.2.7' : '0.2.8', 1 + (d % 4));
    if (d % 2) dl.run(date, 'extension', '0.1.9', 1 + (d % 3));
  }
  db.close();
}
