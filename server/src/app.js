import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { createHash, createHmac } from 'node:crypto';
import { openDb, tx } from './db.js';
import { adminRoutes, downloadCounter } from './admin.js';
import { alertMessage, describeDevice, placeText, testMessage } from './alerts.js';
import { familyAccess } from './family.js';
import { licensorClient, normalizePhone, otpClient, phoneHint } from './integrations.js';
import {
  HttpError,
  RateLimiter,
  cleanText,
  fakeKdf,
  hashSecret,
  newId,
  newToken,
  normalizeEmail,
  sha256,
  validateKdf,
  verifySecret,
} from './security.js';

const KINDS = { item: 256 * 1024, folder: 4 * 1024, settings: 1024 * 1024 };
const RECORD_ID = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_RECORDS = 50_000;
const DAY = 24 * 60 * 60 * 1000;

function cipherText(value, field, max = 2048) {
  if (typeof value !== 'string' || !value.startsWith('v1.') || value.length > max) {
    throw new HttpError(400, 'invalid_' + field);
  }
  return value;
}

export function buildApp(config) {
  const app = Fastify({
    logger: config.logger === false ? false : { level: config.logger },
    bodyLimit: 4 * 1024 * 1024,
    trustProxy: config.trustProxy,
  });
  const db = openDb(config.dbFile);
  const limiter = new RateLimiter();
  app.addHook('onClose', async () => {
    limiter.close();
    // A message on its way is noted in the database once it is sent (each has a time limit).
    await Promise.allSettled([...pendingAlerts]);
    db.close();
  });

  const isAdmin = (userId) => config.adminIds.includes(userId);
  const clientIp = (req) => (config.trustProxy && req.headers['cf-connecting-ip']) || req.ip || '';

  function limit(req, name, max, windowMs, extra = '') {
    if (!limiter.hit(`${name}:${clientIp(req)}:${extra}`, max, windowMs)) {
      throw new HttpError(429, 'too_many_requests');
    }
  }

  // ---------- the Android app and the browser extension ----------
  // The app's pages are served from https://localhost inside the phone, so the API answers that
  // origin too. So does a browser extension (chrome-extension://<id>, Chrome and Edge): it needs
  // this when the user limits its site access to "on click". Sign-in is a bearer token, never a
  // cookie, so no other site or extension can act as the user, and web pages can't claim these origins.
  const appOrigins = new Set(config.appOrigins ?? []);
  const EXTENSION_ORIGIN = /^chrome-extension:\/\/[a-p]{32}$/;
  app.addHook('onRequest', async (req, reply) => {
    const origin = req.headers.origin;
    if (!origin || !(appOrigins.has(origin) || EXTENSION_ORIGIN.test(origin)) || !req.url.startsWith('/api/')) return;
    reply.header('Access-Control-Allow-Origin', origin);
    reply.header('Vary', 'Origin');
    if (req.method === 'OPTIONS') {
      reply.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE');
      reply.header('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      reply.header('Access-Control-Max-Age', '600');
      return reply.status(204).send();
    }
  });

  // ---------- security headers ----------
  app.addHook('onSend', async (req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Cross-Origin-Opener-Policy', 'same-origin');
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    reply.header(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self' 'wasm-unsafe-eval'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self'",
        "connect-src 'self' https://api.pwnedpasswords.com",
        "worker-src 'self'",
        "manifest-src 'self'",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
      ].join('; '),
    );
    if (req.url.startsWith('/api/')) reply.header('Cache-Control', 'no-store');
    return payload;
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError) {
      return reply.status(err.status).send({ error: err.code });
    }
    if (err.validation || err.statusCode === 400 || err.code === 'FST_ERR_CTP_INVALID_JSON_BODY') {
      return reply.status(400).send({ error: 'bad_request' });
    }
    if (err.statusCode === 413) return reply.status(413).send({ error: 'too_large' });
    req.log.error(err);
    return reply.status(500).send({ error: 'server_error' });
  });

  // ---------- statements ----------
  const q = {
    userByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
    userById: db.prepare('SELECT * FROM users WHERE id = ?'),
    insertUser: db.prepare(
      `INSERT INTO users (id, email, name, kdf, auth_hash, protected_key, recovery_hash, recovery_key, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    updateMaster: db.prepare(
      'UPDATE users SET kdf = ?, auth_hash = ?, protected_key = ?, updated_at = ? WHERE id = ?',
    ),
    updateRecovery: db.prepare('UPDATE users SET recovery_hash = ?, recovery_key = ?, updated_at = ? WHERE id = ?'),
    updateName: db.prepare('UPDATE users SET name = ?, updated_at = ? WHERE id = ?'),
    deleteUser: db.prepare('DELETE FROM users WHERE id = ?'),
    insertSession: db.prepare(
      `INSERT INTO sessions (id, user_id, token_hash, device, ip, created_at, last_seen, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    sessionByToken: db.prepare('SELECT * FROM sessions WHERE token_hash = ?'),
    sessionById: db.prepare('SELECT id FROM sessions WHERE id = ?'),
    touchSession: db.prepare('UPDATE sessions SET last_seen = ?, expires_at = ?, ip = ? WHERE id = ?'),
    listSessions: db.prepare(
      'SELECT id, device, ip, created_at, last_seen FROM sessions WHERE user_id = ? ORDER BY last_seen DESC',
    ),
    deleteSession: db.prepare('DELETE FROM sessions WHERE id = ? AND user_id = ?'),
    deleteOtherSessions: db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?'),
    deleteAllSessions: db.prepare('DELETE FROM sessions WHERE user_id = ?'),
    purgeSessions: db.prepare('DELETE FROM sessions WHERE expires_at < ?'),
    listRecords: db.prepare('SELECT kind, id, data, revision, updated_at FROM records WHERE user_id = ?'),
    getRecord: db.prepare('SELECT revision FROM records WHERE user_id = ? AND kind = ? AND id = ?'),
    countRecords: db.prepare('SELECT COUNT(*) AS n FROM records WHERE user_id = ?'),
    insertRecord: db.prepare(
      'INSERT INTO records (user_id, kind, id, data, revision, updated_at) VALUES (?, ?, ?, ?, 1, ?)',
    ),
    updateRecord: db.prepare(
      'UPDATE records SET data = ?, revision = revision + 1, updated_at = ? WHERE user_id = ? AND kind = ? AND id = ?',
    ),
    deleteRecord: db.prepare('DELETE FROM records WHERE user_id = ? AND kind = ? AND id = ?'),
    setPhone: db.prepare('UPDATE users SET phone = ?, otp_enabled = ?, updated_at = ? WHERE id = ?'),
    setLicense: db.prepare('UPDATE users SET license_key = ?, updated_at = ? WHERE id = ?'),
    setSub: db.prepare('UPDATE users SET sub_state = ?, sub_until = ?, sub_reason = ?, sub_checked_at = ? WHERE id = ?'),
    setLicenseReq: db.prepare('UPDATE users SET license_req_id = ?, license_req_state = ? WHERE id = ?'),
    insertTrusted: db.prepare(
      'INSERT INTO trusted_devices (id, user_id, token_hash, device, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
    ),
    trustedByToken: db.prepare('SELECT expires_at FROM trusted_devices WHERE token_hash = ? AND user_id = ?'),
    deleteTrusted: db.prepare('DELETE FROM trusted_devices WHERE user_id = ?'),
    purgeTrusted: db.prepare('DELETE FROM trusted_devices WHERE expires_at < ?'),
    insertShare: db.prepare('INSERT INTO shares (id, user_id, data, meta, created_at, expires_at, views_left) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    shareById: db.prepare('SELECT * FROM shares WHERE id = ?'),
    listShares: db.prepare('SELECT id, meta, created_at, expires_at, views_left FROM shares WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC'),
    countShares: db.prepare('SELECT COUNT(*) AS n FROM shares WHERE user_id = ? AND expires_at > ?'),
    useShareView: db.prepare('UPDATE shares SET views_left = views_left - 1 WHERE id = ?'),
    deleteShare: db.prepare('DELETE FROM shares WHERE id = ?'),
    deleteOwnShare: db.prepare('DELETE FROM shares WHERE id = ? AND user_id = ?'),
    purgeShares: db.prepare('DELETE FROM shares WHERE expires_at < ? OR views_left < 1'),
    setLang: db.prepare('UPDATE users SET lang = ? WHERE id = ?'),
    setLoginAlerts: db.prepare('UPDATE users SET login_alerts = ?, updated_at = ? WHERE id = ?'),
    insertAlert: db.prepare(
      `INSERT INTO login_alerts (token_hash, user_id, session_id, kind, device, ip, country, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    alertByHash: db.prepare('SELECT * FROM login_alerts WHERE token_hash = ?'),
    useAlert: db.prepare('UPDATE login_alerts SET used_at = ? WHERE token_hash = ?'),
    purgeAlerts: db.prepare('DELETE FROM login_alerts WHERE expires_at < ?'),
  };

  const otp = otpClient(config, app.log);
  const licensor = licensorClient(config, app.log);

  const purge = setInterval(() => {
    const now = Date.now();
    q.purgeSessions.run(now);
    q.purgeTrusted.run(now);
    q.purgeShares.run(now);
    q.purgeAlerts.run(now);
    track(family.remind());
    for (const [id, c] of challenges) if (now - c.createdAt > CHALLENGE_TTL) challenges.delete(id);
  }, 10 * 60 * 1000);
  purge.unref?.();
  app.addHook('onClose', async () => clearInterval(purge));

  /** A new signed-in session. kind: login | recovery (a new master password), or null for none. */
  function createSession(req, userId, kind = null) {
    const token = newToken();
    const now = Date.now();
    const device = cleanText(req.body?.device, 80) || cleanText(req.headers['user-agent'], 80);
    const id = newId();
    q.insertSession.run(id, userId, sha256(token), device, clientIp(req), now, now, now + config.sessionDays * DAY);
    if (kind) alertOwner(req, userId, id, kind, device);
    return token;
  }

  // ---------- WhatsApp alerts ----------
  // Sent to the verified number (the one that gets sign-in codes) unless turned off in Settings.
  // Sending happens after the answer; a gateway problem never blocks a sign-in.
  const ALERT_DAYS = 7;
  const ALERT_TOKEN = /^[A-Za-z0-9_-]{43}$/;
  const pendingAlerts = new Set();
  app.decorate('alertsSettled', () => Promise.all([...pendingAlerts]));
  function track(sending) {
    pendingAlerts.add(sending);
    void sending.finally(() => pendingAlerts.delete(sending));
  }

  function rememberLang(req, user) {
    const lang = req.body?.lang;
    if ((lang === 'ar' || lang === 'en') && lang !== user.lang) q.setLang.run(lang, user.id);
  }

  function publicBase(req) {
    if (config.publicUrl) return config.publicUrl;
    const host = String(req.headers.host ?? '');
    if (!/^[A-Za-z0-9.-]+(:\d{1,5})?$/.test(host)) return '';
    const proto = config.trustProxy ? String(req.headers['x-forwarded-proto'] ?? 'https').split(',')[0].trim() : req.protocol;
    return `${proto === 'http' ? 'http' : 'https'}://${host}`;
  }

  function alertOwner(req, userId, sessionId, kind, device) {
    if (!otp) return;
    const user = q.userById.get(userId);
    if (!user?.phone || !user.login_alerts) return;
    const token = newToken();
    const now = Date.now();
    const ip = clientIp(req);
    const cc = config.trustProxy ? String(req.headers['cf-ipcountry'] ?? '').toUpperCase() : '';
    const country = /^[A-Z][A-Z0-9]$/.test(cc) ? cc : '';
    q.insertAlert.run(sha256(token), user.id, sessionId, kind, device, ip, country, now, now + ALERT_DAYS * DAY);
    const base = publicBase(req);
    const text = alertMessage({
      kind, lang: user.lang, email: user.email, device, at: now, ip, country,
      link: base ? `${base}/r/#${token}` : '', timeZone: config.timeZone,
    });
    track(otp.message(user.phone, text, `dp-${kind}-${sessionId}`));
  }

  function publicUser(u) {
    // vaultPath: signed-in accounts are the only ones told where the vault opens.
    return { id: u.id, email: u.email, name: u.name, createdAt: u.created_at, vaultPath: config.vaultPath, ...(isAdmin(u.id) ? { admin: true } : {}) };
  }

  // ---------- WhatsApp codes ----------
  // A challenge is handed out only after the master password check (or to a signed-in user),
  // and lives in memory for 10 minutes.
  const CHALLENGE_TTL = 10 * 60 * 1000;
  const challenges = new Map();

  function otpInfo(u) {
    return { available: Boolean(otp), enabled: Boolean(u.otp_enabled && u.phone), phoneHint: phoneHint(u.phone), alerts: Boolean(u.login_alerts) };
  }

  async function sendCode(req, userId, phone, purpose) {
    if (!otp) throw new HttpError(503, 'otp_unavailable');
    limit(req, 'otp-send', 6, 15 * 60 * 1000, userId);
    const sent = await otp.send(phone, req.body?.lang);
    const id = newToken();
    challenges.set(id, { userId, phone, purpose, requestId: sent.requestId, createdAt: Date.now(), sentAt: Date.now(), attempts: 0, resends: 0 });
    return { challenge: id, phoneHint: phoneHint(phone), expiresIn: sent.expiresIn };
  }

  function challengeFor(id, purpose) {
    const c = challenges.get(String(id ?? ''));
    if (!c || c.purpose !== purpose || Date.now() - c.createdAt > CHALLENGE_TTL) throw new HttpError(400, 'otp_expired');
    return c;
  }

  async function checkCode(id, c, code) {
    const clean = String(code ?? '').replace(/\s/g, '');
    if (!/^\d{4,8}$/.test(clean)) throw new HttpError(400, 'otp_wrong');
    c.attempts += 1;
    if (c.attempts > 5) {
      challenges.delete(id);
      throw new HttpError(429, 'otp_locked');
    }
    const result = await otp.verify(c.requestId, clean);
    if (result === true) {
      challenges.delete(id);
      return;
    }
    if (result === 'wrong_code') throw new HttpError(400, 'otp_wrong');
    challenges.delete(id);
    throw new HttpError(result === 'locked' ? 429 : 400, result === 'locked' ? 'otp_locked' : 'otp_expired');
  }

  function trustDevice(req, userId) {
    const token = newToken();
    const now = Date.now();
    const device = cleanText(req.body?.device, 80) || cleanText(req.headers['user-agent'], 80);
    q.insertTrusted.run(newId(), userId, sha256(token), device, now, now + config.trustDays * DAY);
    return token;
  }

  function isTrusted(userId, token) {
    if (typeof token !== 'string' || !token) return false;
    const row = q.trustedByToken.get(sha256(token), userId);
    return Boolean(row && row.expires_at > Date.now());
  }

  // ---------- subscriptions ----------
  const SUB_FRESH = 6 * 60 * 60 * 1000;
  // Stable per e-mail, so deleting and re-creating an account does not restart the trial.
  const machineIdFor = (u) => 'dp-' + createHmac('sha256', config.secret).update('licensor:' + u.email).digest('hex').slice(0, 24);

  // Every account is also an activation request in licensor, so each new customer shows up there,
  // with licensor's new-request alert. The free trial runs meanwhile. When the owner approves the
  // request in licensor, the key it issues is picked up here and the account switches to it.
  const requestName = (u) => (u.name ? `${u.name} — ${u.email}` : u.email).slice(0, 200);
  const requestNote = (trialUntil) =>
    `درويش باس: حساب جديد. التجربة المجانية حتى ${new Date(trialUntil).toISOString().slice(0, 10)}`;

  async function subscription(u, force = false) {
    if (!licensor) return { state: 'off' };
    const now = Date.now();
    let { sub_state: state, sub_until: until, sub_reason: reason } = u;
    let hasKey = Boolean(u.license_key);
    const request = { id: u.license_req_id ?? null, state: u.license_req_state ?? null };
    const noteRequest = (id, st) => {
      [request.id, request.state] = [id, st];
      q.setLicenseReq.run(id, st, u.id);
    };
    /** A key from an approved request becomes this account's licence if licensor says it's good. */
    const adopt = async (key, machine) => {
      const r = key ? await licensor.check(key, machine) : null;
      if (!r?.valid) return false;
      q.setLicense.run(key, now, u.id);
      hasKey = true;
      [state, until, reason] = ['active', r.expiresAt, null];
      return true;
    };
    const stale = !u.sub_checked_at || now - u.sub_checked_at > SUB_FRESH;
    // A licence end date is exact; a trial is re-checked with licensor at least every 6 hours.
    const ranOut = state === 'active' && until && until < now;
    if (force || stale || !state || ranOut) {
      try {
        const machine = machineIdFor(u);
        if (u.license_key) {
          const r = await licensor.check(u.license_key, machine);
          [state, until, reason] = r.valid ? ['active', r.expiresAt, null] : ['expired', until, r.reason || 'license_invalid'];
        } else {
          let approved = null;
          if (request.state === 'pending') {
            const r = await licensor.requestStatus(request.id).catch(() => null);
            if (r && r.status !== request.state) noteRequest(request.id, r.status);
            if (r?.status === 'approved') approved = r.licenseKey;
          }
          if (!(await adopt(approved, machine))) {
            const t = await licensor.trial(machine);
            [state, until, reason] = [t.expired ? 'expired' : 'trial', t.until, t.expired ? 'trial_ended' : null];
            if (!request.id) {
              // Not sent yet (new account, or licensor was busy last time): sent now, or at the next check.
              const r = await licensor.requestLicense(machine, requestName(u), requestNote(t.until)).catch(() => null);
              if (r) {
                noteRequest(r.requestId, r.status);
                // Same e-mail as an account that was already approved: that licence carries over.
                if (r.status === 'approved') await adopt(r.licenseKey, machine);
              }
            }
          }
        }
        q.setSub.run(state, until ?? null, reason ?? null, now, u.id);
      } catch {
        // Licensor unreachable: keep the last known state. Nobody is locked out by an outage.
        if (!state) return { state: 'unknown', subscribeUrl: config.subscribeUrl || null };
        if (ranOut) state = 'expired';
      }
    }
    return {
      state,
      until: until ?? null,
      reason: reason ?? null,
      hasKey,
      request: request.id ? request : null,
      subscribeUrl: config.subscribeUrl || null,
    };
  }

  async function assertWritable(userId) {
    const u = q.userById.get(userId);
    if (u && (await subscription(u)).state === 'expired') throw new HttpError(402, 'subscription_expired');
  }

  // ---------- auth guard ----------
  async function requireAuth(req) {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) throw new HttpError(401, 'unauthorized');
    const session = q.sessionByToken.get(sha256(token));
    const now = Date.now();
    if (!session || session.expires_at < now) throw new HttpError(401, 'unauthorized');
    if (now - session.last_seen > 60_000) {
      q.touchSession.run(now, now + config.sessionDays * DAY, clientIp(req), session.id);
    }
    req.session = session;
    req.userId = session.user_id;
  }

  async function requireMasterProof(req, user, authKey) {
    limit(req, 'proof', 10, 15 * 60 * 1000, user.id);
    if (!(await verifySecret(authKey, user.auth_hash))) throw new HttpError(403, 'invalid_credentials');
  }

  const family = familyAccess({ db, config, otp, limit, publicBase, cipherText, requireMasterProof, track });
  app.decorate('familyRemind', family.remind);

  // ---------- public routes ----------
  app.get('/api/health', async () => ({
    ok: true,
    registration: config.registration,
    version: '0.2.0',
    features: { otp: Boolean(otp), subscriptions: Boolean(licensor) },
  }));

  app.post('/api/auth/prelogin', async (req) => {
    limit(req, 'prelogin', 60, 15 * 60 * 1000);
    const email = normalizeEmail(req.body?.email);
    const user = q.userByEmail.get(email);
    return { kdf: user ? JSON.parse(user.kdf) : fakeKdf(config.secret, email) };
  });

  app.post('/api/auth/register', async (req) => {
    if (config.registration !== 'open') throw new HttpError(403, 'registration_closed');
    limit(req, 'register', 10, 60 * 60 * 1000);
    const b = req.body || {};
    const email = normalizeEmail(b.email);
    const name = cleanText(b.name, 80);
    const kdf = validateKdf(b.kdf);
    const protectedKey = cipherText(b.protectedKey, 'protected_key');
    const recoveryKey = cipherText(b.recoveryKey, 'recovery_key');
    const authHash = await hashSecret(b.authKey);
    const recoveryHash = await hashSecret(b.recoveryAuthKey);
    if (q.userByEmail.get(email)) throw new HttpError(409, 'email_taken');
    const id = newId();
    const now = Date.now();
    q.insertUser.run(id, email, name, JSON.stringify(kdf), authHash, protectedKey, recoveryHash, recoveryKey, now, now);
    void subscription(q.userById.get(id)).catch(() => undefined); // starts the free trial
    const token = createSession(req, id);
    return { token, user: publicUser(q.userById.get(id)), kdf, protectedKey };
  });

  app.post('/api/auth/login', async (req) => {
    const b = req.body || {};
    const email = normalizeEmail(b.email);
    limit(req, 'login-ip', 30, 15 * 60 * 1000);
    limit(req, 'login-email', 10, 15 * 60 * 1000, email);
    const user = q.userByEmail.get(email);
    const ok = await verifySecret(b.authKey, user?.auth_hash ?? 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=');
    if (!user || !ok) throw new HttpError(401, 'invalid_credentials');
    rememberLang(req, user);
    // Second step: a WhatsApp code, unless this device was trusted after an earlier code.
    if (user.otp_enabled && user.phone && !isTrusted(user.id, b.trustToken)) {
      return { otpRequired: true, ...(await sendCode(req, user.id, user.phone, 'login')) };
    }
    const token = createSession(req, user.id, 'login');
    return { token, user: publicUser(user), kdf: JSON.parse(user.kdf), protectedKey: user.protected_key };
  });

  app.post('/api/auth/login/otp', async (req) => {
    const b = req.body || {};
    limit(req, 'otp-verify', 30, 15 * 60 * 1000);
    const c = challengeFor(b.challenge, 'login');
    await checkCode(b.challenge, c, b.code);
    const user = q.userById.get(c.userId);
    if (!user) throw new HttpError(401, 'invalid_credentials');
    const token = createSession(req, user.id, 'login');
    const trustToken = b.trust ? trustDevice(req, user.id) : undefined;
    return { token, trustToken, user: publicUser(user), kdf: JSON.parse(user.kdf), protectedKey: user.protected_key };
  });

  // Send the code again (new request at the gateway), at most 3 times, 30 s apart.
  app.post('/api/auth/otp/resend', async (req) => {
    const id = String(req.body?.challenge ?? '');
    const c = challenges.get(id);
    if (!c || Date.now() - c.createdAt > CHALLENGE_TTL) throw new HttpError(400, 'otp_expired');
    if (Date.now() - c.sentAt < 30_000 || c.resends >= 3) throw new HttpError(429, 'otp_resend_limited');
    const sent = await otp.send(c.phone, req.body?.lang);
    Object.assign(c, { requestId: sent.requestId, sentAt: Date.now(), attempts: 0, resends: c.resends + 1 });
    return { expiresIn: sent.expiresIn };
  });

  /** The account whose recovery code this is. Every use of the code counts against one limit. */
  async function checkRecovery(req, email) {
    limit(req, 'recover', 10, 60 * 60 * 1000, email);
    const user = q.userByEmail.get(email);
    if (!user || !(await verifySecret(req.body?.recoveryAuthKey, user.recovery_hash))) {
      throw new HttpError(401, 'invalid_recovery');
    }
    return user;
  }

  // The phone that gets the WhatsApp code can be the very phone that is locked or lost. The master
  // password was already right (that is what the challenge proves), and the recovery code stands in
  // for the WhatsApp code. The device is not remembered: it may be somebody else's.
  app.post('/api/auth/login/recovery', async (req) => {
    const b = req.body || {};
    const c = challengeFor(b.challenge, 'login');
    const user = await checkRecovery(req, q.userById.get(c.userId)?.email ?? '');
    // Used once, also when the same challenge comes twice at the same moment.
    if (!challenges.delete(b.challenge)) throw new HttpError(400, 'otp_expired');
    const token = createSession(req, user.id, 'code');
    return { token, user: publicUser(user), kdf: JSON.parse(user.kdf), protectedKey: user.protected_key };
  });

  // Where the vault opens, for someone who kept the recovery code but not the link (it was on the
  // locked phone). The code proves the account, so strangers still can't learn the address.
  app.post('/api/auth/recover/address', async (req) => {
    await checkRecovery(req, normalizeEmail(req.body?.email));
    return { vaultPath: config.vaultPath };
  });

  // Recovery step 1: prove the recovery code, receive the vault key wrapped with it.
  app.post('/api/auth/recover/start', async (req) => {
    const user = await checkRecovery(req, normalizeEmail(req.body?.email));
    return { recoveryKey: user.recovery_key };
  });

  // Recovery step 2: set a new master password (vault key is re-wrapped on the client).
  app.post('/api/auth/recover/finish', async (req) => {
    const b = req.body || {};
    const user = await checkRecovery(req, normalizeEmail(b.email));
    const kdf = validateKdf(b.kdf);
    const protectedKey = cipherText(b.protectedKey, 'protected_key');
    const authHash = await hashSecret(b.authKey);
    tx(db, () => {
      q.updateMaster.run(JSON.stringify(kdf), authHash, protectedKey, Date.now(), user.id);
      q.deleteAllSessions.run(user.id);
    });
    const token = createSession(req, user.id, 'recovery');
    return { token, user: publicUser(user), kdf, protectedKey };
  });

  // ---------- secure share links (public side) ----------
  // Whoever has the link can open it until it expires or runs out of views. The key is in the
  // link's #part, which browsers never send, so the server only ever holds ciphertext.
  const SHARE_ID = /^[a-f0-9]{32}$/;
  function liveShare(req) {
    limit(req, 'share-open', 60, 15 * 60 * 1000);
    const id = String(req.params.id);
    const s = SHARE_ID.test(id) ? q.shareById.get(id) : undefined;
    if (!s || s.expires_at < Date.now() || s.views_left < 1) {
      if (s) q.deleteShare.run(id);
      throw new HttpError(404, 'share_gone');
    }
    return s;
  }

  // Look without using a view: link previews and the "Show" page call this.
  app.get('/api/shares/:id', async (req) => {
    const s = liveShare(req);
    return { expiresAt: s.expires_at, viewsLeft: s.views_left };
  });

  // Opening uses one view; the last view deletes the link. POST, so link previews can't use it up.
  app.post('/api/shares/:id/open', async (req) => {
    const s = liveShare(req);
    if (s.views_left <= 1) q.deleteShare.run(s.id);
    else q.useShareView.run(s.id);
    return { data: s.data, expiresAt: s.expires_at, viewsLeft: s.views_left - 1 };
  });

  // ---------- "not you?" links from WhatsApp alerts (public side) ----------
  // The token comes from the link's #part. It can only sign out the session that caused the alert
  // (and forget the devices trusted to skip the WhatsApp code), nothing else.
  function liveAlert(req) {
    limit(req, 'alert', 30, 15 * 60 * 1000);
    const token = String(req.params.token ?? '');
    const a = ALERT_TOKEN.test(token) ? q.alertByHash.get(sha256(token)) : undefined;
    if (!a || a.expires_at < Date.now()) throw new HttpError(404, 'alert_gone');
    return a;
  }

  app.get('/api/alerts/:token', async (req) => {
    const a = liveAlert(req);
    const signedOut = Boolean(a.used_at) || !q.sessionById.get(a.session_id);
    return {
      kind: a.kind,
      at: a.created_at,
      device: { ar: describeDevice(a.device, 'ar'), en: describeDevice(a.device, 'en') },
      place: { ar: placeText(a.ip, a.country, 'ar'), en: placeText(a.ip, a.country, 'en') },
      signedOut,
      ...(signedOut ? { vaultPath: config.vaultPath } : {}),
    };
  });

  // POST, so a link preview can't do it.
  app.post('/api/alerts/:token/signout', async (req) => {
    const a = liveAlert(req);
    tx(db, () => {
      q.deleteSession.run(a.session_id, a.user_id);
      q.deleteTrusted.run(a.user_id);
      if (!a.used_at) q.useAlert.run(Date.now(), a.token_hash);
    });
    // This link was sent to the customer's own WhatsApp, and they need the vault next.
    return { ok: true, vaultPath: config.vaultPath };
  });

  family.publicRoutes(app);

  // ---------- authenticated routes ----------
  app.register(async (auth) => {
    auth.addHook('preHandler', requireAuth);
    family.ownerRoutes(auth);

    auth.post('/api/auth/logout', async (req) => {
      q.deleteSession.run(req.session.id, req.userId);
      return { ok: true };
    });

    auth.get('/api/account', async (req) => {
      const user = q.userById.get(req.userId);
      if (!user) throw new HttpError(401, 'unauthorized');
      return {
        user: publicUser(user),
        kdf: JSON.parse(user.kdf),
        protectedKey: user.protected_key,
        otp: otpInfo(user),
        subscription: await subscription(user),
      };
    });

    // WhatsApp sign-in confirmation: add a number (a code is sent to it), then confirm it.
    auth.post('/api/account/phone', async (req) => {
      const phone = normalizePhone(req.body?.phone);
      if (!phone) throw new HttpError(400, 'invalid_phone');
      rememberLang(req, q.userById.get(req.userId));
      return sendCode(req, req.userId, phone, 'phone');
    });

    auth.post('/api/account/phone/verify', async (req) => {
      const c = challengeFor(req.body?.challenge, 'phone');
      if (c.userId !== req.userId) throw new HttpError(400, 'otp_expired');
      await checkCode(req.body.challenge, c, req.body?.code);
      q.setPhone.run(c.phone, 1, Date.now(), req.userId);
      // This device just proved it has the phone: it won't be asked again for a while.
      const trustToken = trustDevice(req, req.userId);
      return { otp: otpInfo(q.userById.get(req.userId)), trustToken };
    });

    auth.post('/api/account/otp/disable', async (req) => {
      const user = q.userById.get(req.userId);
      await requireMasterProof(req, user, req.body?.authKey);
      tx(db, () => {
        q.setPhone.run(null, 0, Date.now(), user.id);
        q.deleteTrusted.run(user.id);
      });
      return { otp: otpInfo(q.userById.get(user.id)) };
    });

    // WhatsApp message at every sign-in: on by default once a number is confirmed.
    auth.post('/api/account/alerts', async (req) => {
      if (typeof req.body?.on !== 'boolean') throw new HttpError(400, 'invalid_request');
      q.setLoginAlerts.run(req.body.on ? 1 : 0, Date.now(), req.userId);
      return { otp: otpInfo(q.userById.get(req.userId)) };
    });

    // "Send a test message": shows the number gets alerts, without signing out to try it.
    auth.post('/api/account/alerts/test', async (req, reply) => {
      if (!otp) throw new HttpError(503, 'otp_unavailable');
      const user = q.userById.get(req.userId);
      if (!user?.phone || !user.otp_enabled) throw new HttpError(400, 'otp_not_enabled');
      limit(req, 'alert-test', 3, 60 * 60 * 1000, req.userId); // counts only real sends
      rememberLang(req, user);
      const lang = req.body?.lang === 'en' || req.body?.lang === 'ar' ? req.body.lang : user.lang;
      const r = await otp.message(user.phone, testMessage({ lang, email: user.email }), `dp-test-${newId()}`);
      if (r.ok) return { ok: true, phoneHint: phoneHint(user.phone) };
      // darwish-otp has general messages switched off for this client: say so, it's a setting.
      const error = r.code === 'messages_not_enabled' || r.code === 'insufficient_scope' ? 'messages_not_enabled' : 'alert_test_failed';
      return reply.status(502).send({ error, reason: r.code });
    });

    // Subscription: current state (refreshed from licensor), and activating a licence key.
    auth.get('/api/account/subscription', async (req) => {
      const force = limiter.hit(`sub-refresh:${req.userId}`, 6, 60_000);
      return { subscription: await subscription(q.userById.get(req.userId), force) };
    });

    auth.post('/api/account/subscription', async (req, reply) => {
      if (!licensor) throw new HttpError(404, 'not_found');
      limit(req, 'activate', 5, 15 * 60 * 1000, req.userId);
      limit(req, 'activate-ip', 10, 15 * 60 * 1000);
      const key = String(req.body?.licenseKey ?? '').trim().toUpperCase();
      if (!/^[A-Z0-9][A-Z0-9-]{5,63}$/.test(key)) return reply.status(400).send({ error: 'license_invalid', reason: null });
      const user = q.userById.get(req.userId);
      let r;
      try {
        r = await licensor.check(key, machineIdFor(user));
      } catch {
        throw new HttpError(503, 'licensor_unavailable');
      }
      if (!r.valid) return reply.status(400).send({ error: 'license_invalid', reason: r.reason || null });
      const now = Date.now();
      tx(db, () => {
        q.setLicense.run(key, now, user.id);
        q.setSub.run('active', r.expiresAt ?? null, null, now, user.id);
      });
      return { subscription: await subscription(q.userById.get(user.id)) };
    });

    auth.patch('/api/account', async (req) => {
      q.updateName.run(cleanText(req.body?.name, 80), Date.now(), req.userId);
      return { user: publicUser(q.userById.get(req.userId)) };
    });

    auth.post('/api/account/password', async (req) => {
      const b = req.body || {};
      const user = q.userById.get(req.userId);
      await requireMasterProof(req, user, b.authKey);
      const kdf = validateKdf(b.kdf);
      const protectedKey = cipherText(b.protectedKey, 'protected_key');
      const authHash = await hashSecret(b.newAuthKey);
      tx(db, () => {
        q.updateMaster.run(JSON.stringify(kdf), authHash, protectedKey, Date.now(), user.id);
        q.deleteOtherSessions.run(user.id, req.session.id);
      });
      alertOwner(req, user.id, req.session.id, 'password', req.session.device);
      return { ok: true, kdf, protectedKey };
    });

    auth.post('/api/account/recovery', async (req) => {
      const b = req.body || {};
      const user = q.userById.get(req.userId);
      await requireMasterProof(req, user, b.authKey);
      const recoveryKey = cipherText(b.recoveryKey, 'recovery_key');
      const recoveryHash = await hashSecret(b.recoveryAuthKey);
      q.updateRecovery.run(recoveryHash, recoveryKey, Date.now(), user.id);
      return { ok: true };
    });

    auth.post('/api/account/delete', async (req) => {
      const user = q.userById.get(req.userId);
      await requireMasterProof(req, user, req.body?.authKey);
      q.deleteUser.run(user.id);
      return { ok: true };
    });

    auth.get('/api/sessions', async (req) => {
      return {
        current: req.session.id,
        sessions: q.listSessions.all(req.userId).map((s) => ({
          id: s.id,
          device: s.device,
          ip: s.ip,
          createdAt: s.created_at,
          lastSeen: s.last_seen,
        })),
      };
    });

    auth.delete('/api/sessions/:id', async (req) => {
      q.deleteSession.run(String(req.params.id), req.userId);
      return { ok: true };
    });

    auth.get('/api/sync', async (req) => {
      const user = q.userById.get(req.userId);
      if (!user) throw new HttpError(401, 'unauthorized');
      return {
        user: publicUser(user),
        protectedKey: user.protected_key,
        kdf: JSON.parse(user.kdf),
        otp: otpInfo(user),
        subscription: await subscription(user),
        family: family.list(user.id),
        records: q.listRecords.all(req.userId).map((r) => ({
          kind: r.kind,
          id: r.id,
          data: r.data,
          revision: r.revision,
          updatedAt: r.updated_at,
        })),
        serverTime: Date.now(),
      };
    });

    function recordKey(req) {
      const { kind, id } = req.params;
      if (!Object.hasOwn(KINDS, kind) || !RECORD_ID.test(id)) throw new HttpError(400, 'invalid_record');
      return { kind, id };
    }

    // Create or update one encrypted record. baseRevision gives optimistic concurrency:
    // 0 = must not exist yet; n = must currently be revision n.
    auth.put('/api/records/:kind/:id', async (req) => {
      const { kind, id } = recordKey(req);
      const data = cipherText(req.body?.data, 'data', KINDS[kind]);
      // When the trial or licence has ended the vault stays readable and exportable, but entries can't be added or changed.
      if (kind !== 'settings') await assertWritable(req.userId);
      const base = Number(req.body?.baseRevision ?? 0);
      const now = Date.now();
      return tx(db, () => {
        const existing = q.getRecord.get(req.userId, kind, id);
        if ((existing?.revision ?? 0) !== base) {
          throw new HttpError(409, 'conflict');
        }
        if (existing) {
          q.updateRecord.run(data, now, req.userId, kind, id);
        } else {
          if (q.countRecords.get(req.userId).n >= MAX_RECORDS) throw new HttpError(403, 'quota_exceeded');
          q.insertRecord.run(req.userId, kind, id, data, now);
        }
        return { kind, id, revision: base + 1, updatedAt: now };
      });
    });

    auth.delete('/api/records/:kind/:id', async (req) => {
      const { kind, id } = recordKey(req);
      q.deleteRecord.run(req.userId, kind, id);
      return { ok: true };
    });

    // ---------- secure share links (owner side) ----------
    const SHARE_TTLS = [60 * 60 * 1000, DAY, 7 * DAY, 30 * DAY];
    const MAX_SHARES = 200;

    auth.post('/api/shares', async (req) => {
      limit(req, 'share-create', 30, 15 * 60 * 1000, req.userId);
      const b = req.body || {};
      const data = cipherText(b.data, 'data', 64 * 1024);
      const meta = cipherText(b.meta, 'meta', 4096);
      const ttl = Number(b.expiresIn);
      const views = Number(b.maxViews);
      if (!SHARE_TTLS.includes(ttl)) throw new HttpError(400, 'invalid_expiry');
      if (!Number.isInteger(views) || views < 1 || views > 100) throw new HttpError(400, 'invalid_views');
      await assertWritable(req.userId);
      const now = Date.now();
      if (q.countShares.get(req.userId, now).n >= MAX_SHARES) throw new HttpError(403, 'quota_exceeded');
      const id = newId();
      q.insertShare.run(id, req.userId, data, meta, now, now + ttl, views);
      return { id, createdAt: now, expiresAt: now + ttl, viewsLeft: views };
    });

    auth.get('/api/shares', async (req) => ({
      shares: q.listShares.all(req.userId, Date.now()).map((s) => ({
        id: s.id,
        meta: s.meta,
        createdAt: s.created_at,
        expiresAt: s.expires_at,
        viewsLeft: s.views_left,
      })),
    }));

    auth.delete('/api/shares/:id', async (req) => {
      q.deleteOwnShare.run(String(req.params.id), req.userId);
      return { ok: true };
    });
  });

  // ---------- the owner's dashboard, and counting downloads for it ----------
  const published = config.siteDir ? publishedDownloads(config.siteDir) : [];
  const counter = downloadCounter(db, { timeZone: config.timeZone, limiter });
  app.register(async (scope) => {
    scope.addHook('preHandler', requireAuth);
    adminRoutes(scope, { db, isAdmin, dayOf: counter.dayOf, published });
  });

  // ---------- web vault and landing site (/) ----------
  // The vault's page is at config.vaultPath. The files it loads stay under /app/, because pages open
  // to everybody (/join/, /s/, /r/) load the same ones and mustn't give a secret address away.
  const { vaultPath } = config;
  const secret = vaultPath !== '/app/';
  const cacheHeaders = (reply, filePath) => {
    const immutable = filePath.includes(`${path.sep}assets${path.sep}`) || filePath.includes('/assets/');
    reply.header('Cache-Control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache');
  };
  const hasWeb = Boolean(config.webDist && existsSync(path.join(config.webDist, 'index.html')));
  const hasSite = Boolean(config.siteDir && existsSync(path.join(config.siteDir, 'index.html')));

  // @fastify/static v11 passes the Fastify reply to setHeaders.
  app.register(fastifyStatic, { root: hasWeb ? config.webDist : process.cwd(), prefix: '/app/', serve: hasWeb, index: false, redirect: false, setHeaders: cacheHeaders,
    allowedPath: (file) => !secret || !/index\.html|sw\.js|webmanifest/i.test(decodeURIComponent(file)) });
  if (hasSite) {
    app.register(fastifyStatic, { root: config.siteDir, prefix: '/', decorateReply: false, index: false, redirect: false, setHeaders: cacheHeaders });
  }
  const appPage = (reply, head = '') =>
    reply
      .header('Cache-Control', 'no-cache')
      .type('text/html; charset=utf-8')
      .send(readFileSync(path.join(config.webDist, 'index.html'), 'utf8').replace('</head>', () => `${head}</head>`));
  const vaultPage = (reply) =>
    appPage(reply.header('X-Robots-Tag', 'noindex, nofollow'), `<meta name="vault-path" content="${vaultPath}" /><link rel="manifest" href="${vaultPath}manifest.webmanifest" />`);
  if (hasWeb) {
    app.get(vaultPath.slice(0, -1), (req, reply) => reply.redirect(vaultPath));
    app.get(vaultPath, (req, reply) => vaultPage(reply));
    if (secret) {
      for (const [file, type] of [['sw.js', 'text/javascript'], ['manifest.webmanifest', 'application/manifest+json']]) {
        app.get(vaultPath + file, (req, reply) =>
          reply.header('Cache-Control', 'no-store').type(`${type}; charset=utf-8`).send(readFileSync(path.join(config.webDist, file), 'utf8')));
      }
      // Bookmarks and installed apps from before: the public site sends a signed-in browser on to the vault.
      const moved = (req, reply) => reply.header('Cache-Control', 'no-store').redirect('/#open');
      app.get('/app', moved);
      app.get('/app/', moved);
      app.get('/app/sw.js', (req, reply) => reply.header('Cache-Control', 'no-store').type('text/javascript; charset=utf-8').send(RETIRED_WORKER));
    }
    // Creating an account. Signing in is only at the vault's address.
    app.get('/join', (req, reply) => reply.redirect('/join/'));
    app.get('/join/', (req, reply) => appPage(reply));
    // Secure share links: /s/#<id>.<key> opens the viewer inside the web app.
    app.get('/s', (req, reply) => reply.redirect('/s/'));
    app.get('/s/', (req, reply) => appPage(reply));
    app.get('/r', (req, reply) => reply.redirect('/r/'));
    app.get('/r/', (req, reply) => appPage(reply));
    // For the family of an account's owner: /family/#<code on their card>.
    app.get('/family', (req, reply) => reply.redirect('/family/'));
    app.get('/family/', (req, reply) => appPage(reply));
  }
  // With a secret address, the "Open your vault" buttons stay hidden until site.js finds a signed-in account.
  const siteHtml = hasSite ? versionedPage(config.siteDir).replaceAll('data-vault href="/app/"', secret ? 'data-vault hidden' : 'data-vault href="/app/"') : null;
  // Download links go through /get/<file>, which counts and then sends the browser to the file. The
  // files themselves come from Cloudflare's cache most of the time, so they can't be counted here.
  // Links to an older version, or to the fixed names used at first, get the current file.
  const download = (d) => (req, reply) => {
    counter.count(req, clientIp(req), d);
    return reply.header('Cache-Control', 'no-store').redirect(`/downloads/${d.file}?v=${d.hash}`);
  };
  for (const d of published) app.get(`/downloads/${d.legacy}`, download(d));
  app.get('/get/:file', (req, reply) => {
    const d = published.find((p) => p.legacy === req.params.file || p.pattern.test(req.params.file));
    return d ? download(d)(req, reply) : reply.redirect('/');
  });
  app.get('/', (req, reply) => {
    if (siteHtml) return reply.header('Cache-Control', 'no-cache').type('text/html; charset=utf-8').send(siteHtml);
    if (hasWeb && !secret) return reply.redirect(vaultPath);
    return reply.status(404).send({ error: 'not_found' });
  });

  // The stores link to these two: the privacy policy, and how to delete an account without the app.
  for (const page of ['privacy', 'delete-account']) {
    if (!hasSite || !existsSync(path.join(config.siteDir, `${page}.html`))) continue;
    const html = versionedPage(config.siteDir, `${page}.html`);
    app.get(`/${page}`, (req, reply) => reply.header('Cache-Control', 'no-cache').type('text/html; charset=utf-8').send(html));
    app.get(`/${page}/`, (req, reply) => reply.redirect(`/${page}`));
  }

  // Unknown API routes get JSON 404; addresses under the vault's open the vault; anything else goes home.
  app.setNotFoundHandler((req, reply) => {
    const url = req.url.split('?')[0];
    const isApi = url === '/api' || url.startsWith('/api/');
    if (!isApi && req.method === 'GET') {
      if (hasWeb && url.startsWith(vaultPath)) return vaultPage(reply);
      if (hasSite || (hasWeb && !secret)) return reply.redirect('/');
    }
    return reply.status(404).send({ error: 'not_found' });
  });

  return app;
}

/** Replaces the offline worker of vaults installed at /app/, which would keep an old copy there. */
const RETIRED_WORKER = `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.registration.unregister()));
`;

const fingerprint = (file) => createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 10);

/** What site/build.mjs publishes, each with its old fixed name and the marker for its version. */
const DOWNLOADS = [
  { name: 'android', legacy: 'darwish-pass.apk', file: /^DarwishPass-\d+\.\d+\.\d+\.apk$/ },
  { name: 'extension', legacy: 'darwish-pass-extension.zip', file: /^darwish-pass-extension-\d+\.\d+\.\d+\.zip$/ },
];

/** The published downloads, from site/downloads/<name>.json. `hash` is the file's fingerprint. */
export function publishedDownloads(siteDir) {
  const found = [];
  for (const d of DOWNLOADS) {
    try {
      const a = JSON.parse(readFileSync(path.join(siteDir, 'downloads', `${d.name}.json`), 'utf8'));
      const ok = /^\d+\.\d+\.\d+$/.test(a.version) && d.file.test(a.file) && a.file.includes(a.version);
      const full = path.join(siteDir, 'downloads', a.file);
      if (ok && existsSync(full)) found.push({ name: d.name, legacy: d.legacy, pattern: d.file, version: a.version, file: a.file, hash: fingerprint(full) });
    } catch {
      /* not published */
    }
  }
  return found;
}

/**
 * A page of the public site (the landing page) with a fingerprint on each file it links to (site.css?v=…). Cloudflare tells
 * browsers to keep CSS, JS and downloads for hours whatever the server says, so a page update
 * could show with the old stylesheet. A new fingerprint is a new address, so it is fetched fresh.
 * Fonts are left alone: the preload link must match the stylesheet's own font address.
 */
export function versionedPage(siteDir, page = 'index.html') {
  let html = readFileSync(path.join(siteDir, page), 'utf8');
  // Each download: its versioned file, with the version next to its button.
  for (const d of publishedDownloads(siteDir)) {
    html = html
      .replaceAll(`href="/downloads/${d.legacy}"`, `href="/get/${d.file}"`)
      .replaceAll(`<!--${d.name}-version-->`, `<span class="ver" dir="ltr">v${d.version}</span>`);
  }
  return html.replace(/(href|src)="(\/[\w./-]+\.(?:css|js|zip|apk|png|svg|ico))"/g, (whole, attr, file) => {
    const full = path.join(siteDir, ...file.split('/').filter(Boolean));
    if (!existsSync(full)) return whole;
    return `${attr}="${file}?v=${fingerprint(full)}"`;
  });
}
