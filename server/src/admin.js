// The owner's dashboard: who the customers are, and how often the apps were downloaded.
// It shows what the server knows about an account. Passwords and entry names aren't among
// that: the server holds them only encrypted, so the dashboard can count entries, not read them.
import { describeDevice } from './alerts.js';
import { HttpError } from './security.js';

const DAY = 24 * 60 * 60 * 1000;
/** Link previews, crawlers and scripts follow download links too; they aren't downloads. */
const NOT_A_PERSON = /bot\b|crawl|spider|slurp|preview|facebookexternalhit|^whatsapp\/|curl|wget|python|go-http|java\/|okhttp|headless|monitor|scan/i;

/** Counts downloads per day, app and version. Nothing about who downloaded is kept. */
export function downloadCounter(db, { timeZone, limiter }) {
  const add = db.prepare(
    `INSERT INTO downloads (day, name, version, n) VALUES (?, ?, ?, 1)
     ON CONFLICT (day, name, version) DO UPDATE SET n = n + 1`,
  );
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const dayOf = (ts) => fmt.format(ts); // 2026-12-23
  return {
    dayOf,
    count(req, ip, { name, version }) {
      const ua = String(req.headers['user-agent'] ?? '');
      if (req.method !== 'GET' || !ua || NOT_A_PERSON.test(ua)) return;
      if (/prefetch|prerender/i.test(`${req.headers['sec-purpose'] ?? ''} ${req.headers.purpose ?? ''}`)) return;
      // A double click, or a download manager asking twice, is one download.
      if (!limiter.hit(`download:${name}:${ip}:${ua}`, 1, 60_000)) return;
      add.run(dayOf(Date.now()), name, version);
    },
  };
}

/** The subscription as of now: a trial or licence whose end has passed is over, checked lately or not. */
function subState(u, now) {
  if (!u.sub_state) return 'unknown';
  return u.sub_state !== 'expired' && u.sub_until && u.sub_until < now ? 'expired' : u.sub_state;
}

/** Routes under /api/admin. `scope` is a Fastify scope that already requires a signed-in user. */
export function adminRoutes(scope, { db, isAdmin, dayOf, published }) {
  const q = {
    customers: db.prepare(
      `SELECT u.id, u.email, u.name, u.phone, u.otp_enabled, u.created_at, u.sub_state, u.sub_until,
              u.license_key IS NOT NULL AS has_key, u.license_req_id, u.license_req_state,
              (SELECT COUNT(*) FROM records r WHERE r.user_id = u.id AND r.kind = 'item') AS entries,
              (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.expires_at > ?1) AS devices,
              (SELECT MAX(s.last_seen) FROM sessions s WHERE s.user_id = u.id) AS last_seen
         FROM users u ORDER BY u.created_at DESC`,
    ),
    customer: db.prepare('SELECT id FROM users WHERE id = ?'),
    devices: db.prepare('SELECT device, created_at, last_seen FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY last_seen DESC'),
    downloads: db.prepare('SELECT day, name, version, n FROM downloads ORDER BY day'),
  };

  scope.addHook('preHandler', async (req) => {
    if (!isAdmin(req.userId)) throw new HttpError(403, 'forbidden');
  });

  function downloads(now) {
    const today = dayOf(now);
    const from = (days) => dayOf(now - (days - 1) * DAY);
    const [week, month] = [from(7), from(30)];
    const rows = q.downloads.all();
    const apps = ['android', 'extension'].map((name) => {
      const mine = rows.filter((r) => r.name === name);
      const sum = (since) => mine.reduce((s, r) => (r.day >= since ? s + r.n : s), 0);
      const versions = new Map();
      for (const r of mine) versions.set(r.version, (versions.get(r.version) ?? 0) + r.n);
      return {
        name,
        current: published.find((d) => d.name === name)?.version ?? null,
        total: sum(''),
        today: sum(today),
        week: sum(week),
        month: sum(month),
        versions: [...versions].map(([version, n]) => ({ version, n })).sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true })),
      };
    });
    return { since: rows[0]?.day ?? null, apps };
  }

  scope.get('/api/admin/overview', async () => {
    const now = Date.now();
    const customers = q.customers.all(now).filter((u) => !isAdmin(u.id)).map((u) => ({
      id: u.id,
      email: u.email,
      name: u.name,
      phone: u.phone ?? null,
      otp: Boolean(u.otp_enabled && u.phone),
      createdAt: u.created_at,
      lastSeen: u.last_seen ?? null,
      entries: u.entries,
      devices: u.devices,
      subscription: { state: subState(u, now), until: u.sub_until ?? null, hasKey: Boolean(u.has_key) },
      request: u.license_req_id ? { id: u.license_req_id, state: u.license_req_state } : null,
    }));
    return { now, customers, downloads: downloads(now) };
  });

  scope.get('/api/admin/customers/:id/devices', async (req) => {
    const id = String(req.params.id);
    if (!q.customer.get(id)) throw new HttpError(404, 'not_found');
    return {
      devices: q.devices.all(id, Date.now()).map((s) => ({
        device: { ar: describeDevice(s.device, 'ar'), en: describeDevice(s.device, 'en') },
        createdAt: s.created_at,
        lastSeen: s.last_seen,
      })),
    };
  });
}
