// Stand-ins for darwish-otp and licensor, speaking the same HTTP API. Used by tests and by
// `node test/fakes.js` for trying the app locally (codes are printed to the console).
import { createServer } from 'node:http';
import { randomInt, randomUUID } from 'node:crypto';

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
}

function serve(handler) {
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      let parsed = {};
      try {
        parsed = body ? JSON.parse(body) : {};
      } catch {
        return json(res, 400, { error: { code: 'bad_json' } });
      }
      handler(req, res, parsed);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

export async function fakeGateway({ apiKey = 'sk_test_fake', log = false } = {}) {
  const requests = new Map();
  // messagesAllowed: darwish-otp's per-client "Allow general messages" switch.
  const state = { sent: [], lastCode: null, messages: [], messagesAllowed: true };
  const server = await serve((req, res, b) => {
    if (req.headers.authorization !== `Bearer ${apiKey}`) return json(res, 401, { error: { code: 'unauthorized' } });
    if (req.url === '/v1/otp/send') {
      if (!/^\+[1-9]\d{7,14}$/.test(b.phone ?? '')) return json(res, 400, { error: { code: 'invalid_phone' } });
      const id = `otp_${randomUUID().replaceAll('-', '')}`;
      const code = String(randomInt(0, 1e6)).padStart(6, '0');
      requests.set(id, { code, attempts: 0, used: false });
      state.sent.push({ phone: b.phone, lang: b.lang, template: b.template });
      state.lastCode = code;
      if (log) console.log(`[fake whatsapp] code for ${b.phone}: ${code}`);
      return json(res, 200, { request_id: id, expires_in: 300 });
    }
    if (req.url === '/v1/messages/send') {
      if (!state.messagesAllowed) return json(res, 403, { error: { code: 'messages_not_enabled' } });
      if (!/^\+[1-9]\d{7,14}$/.test(b.phone ?? '')) return json(res, 400, { error: { code: 'invalid_phone' } });
      state.messages.push({ phone: b.phone, text: b.text, key: b.idempotency_key });
      if (log) console.log(`[fake whatsapp] message to ${b.phone}:\n${b.text}\n`);
      return json(res, 200, { ok: true, message_id: state.messages.length, status: 'queued', phone: b.phone });
    }
    if (req.url === '/v1/otp/verify') {
      const r = requests.get(b.request_id);
      if (!r) return json(res, 404, { error: { code: 'not_found' } });
      if (r.used) return json(res, 200, { valid: false, reason: 'already_used' });
      if (r.attempts >= 3) return json(res, 200, { valid: false, reason: 'locked' });
      r.attempts += 1;
      if (String(b.code) === r.code) {
        r.used = true;
        return json(res, 200, { valid: true });
      }
      return json(res, 200, { valid: false, reason: r.attempts >= 3 ? 'locked' : 'wrong_code', attempts_left: 3 - r.attempts });
    }
    json(res, 404, { error: { code: 'not_found' } });
  });
  return { url: `http://127.0.0.1:${server.address().port}`, apiKey, state, close: () => server.close() };
}

export async function fakeLicensor({ productId = 'darwish-pass', trialDays = 14, keys = {}, log = false } = {}) {
  const trials = new Map();
  // Activation requests: { requestId, machineId, machineName, note, status, licenseKey }
  const requests = [];
  // busy: licensor's per-address limit on new requests (429).
  const state = { trialExpired: false, down: false, busy: false, keys: { ...keys }, requests };
  const server = await serve((req, res, b) => {
    if (state.down) return json(res, 503, { valid: false, degraded: true });
    const asked = /^\/api\/request-license\/status\/(\d+)$/.exec(req.url);
    if (req.method === 'GET' && asked) {
      const r = requests.find((x) => x.requestId === Number(asked[1]));
      if (!r) return json(res, 404, { error: 'الطلب مش موجود' });
      return json(res, 200, { status: r.status, requestId: r.requestId, licenseKey: r.licenseKey, adminNote: null });
    }
    if (b.productId !== productId) return json(res, 404, { error: 'منتج غير معروف' });
    if (req.url === '/api/request-license') {
      if (state.busy) return json(res, 429, { error: 'طلبات كثيرة — حاول بعد قليل' });
      // Like licensor: the same machine gets its pending or approved request back.
      const old = requests.findLast((x) => x.machineId === b.machineId && (x.status === 'pending' || (x.status === 'approved' && x.licenseKey)));
      if (old) return json(res, 200, { status: old.status, requestId: old.requestId, ...(old.licenseKey ? { licenseKey: old.licenseKey } : {}) });
      const r = { requestId: requests.length + 1, machineId: b.machineId, machineName: b.machineName, note: b.customerNote, status: 'pending', licenseKey: null };
      requests.push(r);
      if (log) console.log(`[fake licensor] activation request #${r.requestId}: ${r.machineName}`);
      return json(res, 200, { status: 'pending', requestId: r.requestId });
    }
    if (req.url === '/api/trial') {
      if (!trials.has(b.machineId)) trials.set(b.machineId, new Date().toISOString());
      const daysLeft = state.trialExpired ? 0 : trialDays;
      return json(res, 200, { startedAt: trials.get(b.machineId), daysLeft, expired: daysLeft <= 0, trialDays });
    }
    if (req.url === '/api/check') {
      const k = state.keys[String(b.licenseKey).toUpperCase()];
      if (!k) return json(res, 200, { valid: false, reason: 'اللايسنس مش موجودة' });
      if (k.expiresAt < Date.now()) return json(res, 200, { valid: false, reason: 'اللايسنس انتهت' });
      if (log) console.log(`[fake licensor] ${b.licenseKey} ok for ${b.machineId}`);
      return json(res, 200, { valid: true, licenseKey: b.licenseKey, productId, expiresAt: new Date(k.expiresAt).toISOString(), maxMachines: 1 });
    }
    json(res, 404, { error: 'not found' });
  });
  // The owner's buttons in licensor's dashboard.
  const find = (id) => requests.find((x) => x.requestId === id) ?? requests.findLast((x) => x.status === 'pending');
  const approve = (id, days = 365) => {
    const r = find(id);
    if (!r) return null;
    const key = `REQ${String(r.requestId).padStart(4, '0')}-${randomInt(1000, 10000)}-${randomInt(1000, 10000)}`;
    state.keys[key] = { expiresAt: Date.now() + days * 86_400_000 };
    Object.assign(r, { status: 'approved', licenseKey: key });
    return key;
  };
  const reject = (id) => {
    const r = find(id);
    if (r) r.status = 'rejected';
    return r ?? null;
  };
  const remove = (id) => {
    const i = requests.findIndex((x) => x.requestId === id);
    if (i >= 0) requests.splice(i, 1);
  };
  return { url: `http://127.0.0.1:${server.address().port}`, productId, state, approve, reject, remove, close: () => server.close() };
}

// Local playground: prints the env lines to start the server against these fakes.
if (import.meta.url === `file://${process.argv[1]?.replaceAll('\\', '/')}` || process.argv[1]?.endsWith('fakes.js')) {
  const year = Date.now() + 365 * 86_400_000;
  const gw = await fakeGateway({ log: true });
  const lic = await fakeLicensor({ log: true, keys: { 'DEMO-1234-5678': { expiresAt: year } } });
  console.log(`OTP_GATEWAY_URL=${gw.url} OTP_API_KEY=${gw.apiKey} LICENSOR_URL=${lic.url} LICENSOR_PRODUCT_ID=${lic.productId}`);
  console.log('Licence key that works: DEMO-1234-5678');
}
