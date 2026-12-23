// Trusted family: people who may open the vault, to read only, if its owner dies or can't be reached.
//
// Each person holds a card with a random code. The code alone opens nothing: they ask first, the
// owner is told on WhatsApp every day, and only if nobody refuses for as long as the owner chose does
// the server hand over the vault. It hands over ciphertext: the vault key it keeps for that person is
// encrypted with the card's code, which never reaches the server, so the server can't open it either.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { HttpError, b64Bytes, newId, sha256 } from './security.js';
import { familyMessage, maskEmail } from './alerts.js';

const DAY = 24 * 60 * 60 * 1000;
export const WAIT_DAYS = [1, 3, 7, 14, 30];
const MAX_PEOPLE = 10;

export function familyAccess({ db, config, otp, limit, publicBase, cipherText, requireMasterProof, track }) {
  const q = {
    insert: db.prepare('INSERT INTO family (id, user_id, code_hash, protected_key, meta, wait_days, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    byCode: db.prepare('SELECT * FROM family WHERE code_hash = ?'),
    byId: db.prepare('SELECT * FROM family WHERE id = ?'),
    list: db.prepare('SELECT * FROM family WHERE user_id = ? ORDER BY created_at'),
    asked: db.prepare('SELECT * FROM family WHERE requested_at IS NOT NULL'),
    ask: db.prepare('UPDATE family SET requested_at = ?, refused_at = NULL, opened_at = NULL, told = NULL WHERE id = ? AND requested_at IS NULL'),
    refuse: db.prepare('UPDATE family SET requested_at = NULL, opened_at = NULL, told = NULL, refused_at = ? WHERE id = ? AND requested_at IS NOT NULL'),
    open: db.prepare('UPDATE family SET opened_at = ? WHERE id = ? AND opened_at IS NULL'),
    told: db.prepare('UPDATE family SET told = ? WHERE id = ? AND requested_at = ?'),
    remove: db.prepare('DELETE FROM family WHERE id = ? AND user_id = ?'),
    user: db.prepare('SELECT * FROM users WHERE id = ?'),
    records: db.prepare("SELECT kind, id, data, revision, updated_at AS updatedAt FROM records WHERE user_id = ? AND kind IN ('item', 'folder')"),
  };

  const opensAt = (f) => (f.requested_at ? f.requested_at + f.wait_days * DAY : null);
  const state = (f) => (!f.requested_at ? 'closed' : Date.now() < opensAt(f) ? 'waiting' : 'open');

  // The owner's link to refuse. It is computed, not stored, so every day's message carries the same
  // one, and it stops working as soon as that request is over.
  const stopMac = (f) => createHmac('sha256', config.secret).update(`family-stop:${f.id}:${f.requested_at}`).digest('base64url');
  function byStopLink(req) {
    limit(req, 'alert', 30, 15 * 60 * 1000);
    const [, id, mac] = /^([a-f0-9]{32})\.([A-Za-z0-9_-]{43})$/.exec(String(req.params.token ?? '')) ?? [];
    const f = id && q.byId.get(id);
    if (!f?.requested_at || !timingSafeEqual(Buffer.from(mac), Buffer.from(stopMac(f)))) throw new HttpError(404, 'alert_gone');
    return f;
  }

  // ---------- telling the owner ----------
  // Once when somebody asks, once a day while the wait lasts, and once when the vault is opened.
  // `told` holds the last one that was sent, so a message the gateway refused is tried again later.
  // The sign-in alerts switch doesn't turn these off.
  const sending = new Set();
  async function tell(f, base = config.publicUrl) {
    const due = f.opened_at ? 'opened' : state(f) === 'waiting' ? `asked-${Math.floor((Date.now() - f.requested_at) / DAY)}` : null;
    const user = q.user.get(f.user_id);
    if (!due || due === f.told || !otp || !user?.phone || sending.has(f.id)) return;
    sending.add(f.id);
    try {
      const link = base ? `${base}/r/#f.${f.id}.${stopMac(f)}` : '';
      const text = familyMessage({ lang: user.lang, email: user.email, opened: f.opened_at, opensAt: opensAt(f), link, timeZone: config.timeZone });
      const r = await otp.message(user.phone, text, `dp-family-${f.id}-${f.requested_at}-${due}`);
      if (r.ok) q.told.run(due, f.id, f.requested_at);
    } finally {
      sending.delete(f.id);
    }
  }
  // The daily messages are sent by a timer, so their link needs PUBLIC_URL to be set.
  const remind = () => Promise.all(q.asked.all().map((f) => tell(f)));

  // ---------- the person with the card ----------
  // The code is 160 random bits, so its plain hash can be looked up and not guessed.
  function byCode(req) {
    limit(req, 'family', 30, 15 * 60 * 1000);
    b64Bytes(req.body?.codeKey, { min: 32, max: 32, field: 'code' });
    const f = q.byCode.get(sha256(req.body.codeKey));
    if (!f) throw new HttpError(404, 'family_unknown');
    return f;
  }
  function view(f) {
    const user = q.user.get(f.user_id);
    return {
      state: state(f),
      owner: user.name || maskEmail(user.email),
      waitDays: f.wait_days,
      opensAt: opensAt(f),
      refusedAt: f.refused_at,
      askAgainAt: f.refused_at ? f.refused_at + DAY : null,
    };
  }

  function publicRoutes(app) {
    app.post('/api/family/look', async (req) => view(byCode(req)));

    app.post('/api/family/ask', async (req) => {
      const f = byCode(req);
      // A refused request can't be repeated at once, or the card could be used to flood the owner.
      if (!f.requested_at && f.refused_at && Date.now() < f.refused_at + DAY) throw new HttpError(429, 'family_refused');
      q.ask.run(Date.now(), f.id);
      const now = q.byId.get(f.id);
      track(tell(now, publicBase(req)));
      return view(now);
    });

    app.post('/api/family/open', async (req) => {
      const f = byCode(req);
      if (state(f) !== 'open') throw new HttpError(403, 'family_not_open');
      q.open.run(Date.now(), f.id);
      track(tell(q.byId.get(f.id), publicBase(req)));
      return { ...view(f), protectedKey: f.protected_key, records: q.records.all(f.user_id) };
    });

    // The owner's link from WhatsApp. Looking changes nothing, so a link preview can't refuse.
    app.get('/api/family/stop/:token', async (req) => {
      const f = byStopLink(req);
      return { askedAt: f.requested_at, opensAt: opensAt(f), openedAt: f.opened_at };
    });
    app.post('/api/family/stop/:token', async (req) => {
      q.refuse.run(Date.now(), byStopLink(req).id);
      // As with the other alerts: the link came to the owner's own WhatsApp, and they need the vault next.
      return { ok: true, vaultPath: config.vaultPath };
    });
  }

  // ---------- the owner ----------
  const list = (userId) =>
    q.list.all(userId).map((f) => ({
      id: f.id,
      meta: f.meta,
      waitDays: f.wait_days,
      requestedAt: f.requested_at,
      opensAt: opensAt(f),
      openedAt: f.opened_at,
      refusedAt: f.refused_at,
    }));

  function ownerRoutes(auth) {
    auth.post('/api/family', async (req) => {
      const b = req.body || {};
      await requireMasterProof(req, q.user.get(req.userId), b.authKey);
      b64Bytes(b.codeKey, { min: 32, max: 32, field: 'code' });
      if (!WAIT_DAYS.includes(b.waitDays)) throw new HttpError(400, 'invalid_wait');
      const protectedKey = cipherText(b.protectedKey, 'protected_key');
      const meta = cipherText(b.meta, 'meta');
      if (q.list.all(req.userId).length >= MAX_PEOPLE) throw new HttpError(400, 'family_full');
      q.insert.run(newId(), req.userId, sha256(b.codeKey), protectedKey, meta, b.waitDays, Date.now());
      return { family: list(req.userId) };
    });
    const mine = (req) => {
      const f = q.byId.get(String(req.params.id));
      if (f?.user_id !== req.userId) throw new HttpError(404, 'not_found');
      return f;
    };
    auth.post('/api/family/:id/refuse', async (req) => {
      q.refuse.run(Date.now(), mine(req).id);
      return { family: list(req.userId) };
    });
    auth.delete('/api/family/:id', async (req) => {
      q.remove.run(mine(req).id, req.userId);
      return { family: list(req.userId) };
    });
  }

  return { publicRoutes, ownerRoutes, list, remind };
}
