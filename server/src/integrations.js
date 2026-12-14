// Clients for the two in-house services Darwish Pass talks to on the same server:
// the WhatsApp OTP gateway (darwish-otp) and the licence server (licensor).
import { HttpError } from './security.js';

const TIMEOUT = 8000;

async function post(url, body, headers = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT),
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* empty or non-JSON body */
  }
  return { status: res.status, json };
}

/** WhatsApp codes through darwish-otp. Returns null when not configured. */
export function otpClient(config, log) {
  if (!config.otpApiKey) return null;
  const base = config.otpUrl.replace(/\/+$/, '');
  const auth = { authorization: `Bearer ${config.otpApiKey}` };
  return {
    /** Sends a code; returns the gateway's request id. */
    async send(phone, lang) {
      let r;
      try {
        r = await post(`${base}/v1/otp/send`, { phone, template: 'login', lang: lang === 'en' ? 'en' : 'ar' }, auth);
      } catch (e) {
        log.warn({ err: e.message }, 'otp gateway unreachable');
        throw new HttpError(503, 'otp_unavailable');
      }
      if (r.status === 200 && r.json?.request_id) return { requestId: r.json.request_id, expiresIn: r.json.expires_in ?? 300 };
      const code = r.json?.error?.code;
      if (code === 'invalid_phone') throw new HttpError(400, 'invalid_phone');
      if (code === 'resend_limited' || r.status === 429) throw new HttpError(429, 'otp_resend_limited');
      log.warn({ status: r.status, code }, 'otp gateway refused to send');
      throw new HttpError(503, 'otp_unavailable');
    },
    /**
     * A plain WhatsApp message (an account alert). Never throws: returns true when queued.
     * The gateway client needs "Allow general messages" on in darwish-otp's admin.
     */
    /** { ok: true }, or { ok: false, code } with the gateway's reason (or "unreachable"). Never throws. */
    async message(phone, text, idempotencyKey) {
      try {
        const r = await post(`${base}/v1/messages/send`, { phone, text, idempotency_key: idempotencyKey }, auth);
        if (r.status === 200 && r.json?.ok !== false) return { ok: true };
        const code = String(r.json?.error?.code ?? `http_${r.status}`);
        log.warn({ status: r.status, code }, 'whatsapp message refused by the gateway');
        return { ok: false, code };
      } catch (e) {
        log.warn({ err: e.message }, 'otp gateway unreachable (message)');
        return { ok: false, code: 'unreachable' };
      }
    },
    /** true, or the reason: wrong_code | expired | locked | already_used */
    async verify(requestId, code) {
      let r;
      try {
        r = await post(`${base}/v1/otp/verify`, { request_id: requestId, code }, auth);
      } catch (e) {
        log.warn({ err: e.message }, 'otp gateway unreachable');
        throw new HttpError(503, 'otp_unavailable');
      }
      if (r.status === 200 && r.json) return r.json.valid === true ? true : r.json.reason || 'wrong_code';
      if (r.status === 404) return 'expired';
      throw new HttpError(503, 'otp_unavailable');
    },
  };
}

/** Subscriptions through licensor. Returns null when not configured. */
export function licensorClient(config, log) {
  if (!config.licensorProduct) return null;
  const base = config.licensorUrl.replace(/\/+$/, '');
  const productId = config.licensorProduct;
  return {
    /** Starts (or reads) the free trial for this account. Throws on outage. */
    async trial(machineId) {
      const r = await post(`${base}/api/trial`, { productId, machineId });
      if (r.status !== 200 || typeof r.json?.daysLeft !== 'number') {
        log.warn({ status: r.status }, 'licensor trial failed');
        throw new Error('licensor_unavailable');
      }
      const started = Date.parse(r.json.startedAt);
      const days = Number(r.json.trialDays);
      const until = Number.isFinite(started) && Number.isFinite(days) ? started + days * 86_400_000 : Date.now() + r.json.daysLeft * 86_400_000;
      return { daysLeft: r.json.daysLeft, expired: Boolean(r.json.expired), until };
    },
    /** { valid, expiresAt?, reason? }; throws on outage (including licensor's degraded 503). */
    async check(licenseKey, machineId) {
      const r = await post(`${base}/api/check`, { licenseKey, productId, machineId });
      if (r.status === 200 && r.json && typeof r.json.valid === 'boolean') {
        return r.json.valid
          ? { valid: true, expiresAt: r.json.expiresAt ? Date.parse(r.json.expiresAt) : null }
          : { valid: false, reason: String(r.json.reason ?? '') };
      }
      log.warn({ status: r.status }, 'licensor check failed');
      throw new Error('licensor_unavailable');
    },
    /** Files an activation request for this account: it shows in licensor's requests, with its alert.
     * The same account again gets the same request back. { requestId, status, licenseKey }; throws on outage. */
    async requestLicense(machineId, machineName, note) {
      const r = await post(`${base}/api/request-license`, { productId, machineId, machineName, customerNote: note });
      if (r.status === 200 && Number.isInteger(r.json?.requestId)) {
        return { requestId: r.json.requestId, status: String(r.json.status), licenseKey: r.json.licenseKey ?? null };
      }
      log.warn({ status: r.status }, 'licensor activation request failed');
      throw new Error('licensor_unavailable');
    },
    /** pending | approved (with its licenseKey) | rejected | gone (deleted in licensor). Throws on outage. */
    async requestStatus(requestId) {
      const res = await fetch(`${base}/api/request-license/status/${encodeURIComponent(requestId)}`, { signal: AbortSignal.timeout(TIMEOUT) });
      if (res.status === 404) return { status: 'gone', licenseKey: null };
      const json = await res.json().catch(() => null);
      if (res.status === 200 && json?.status) return { status: String(json.status), licenseKey: json.licenseKey ?? null };
      log.warn({ status: res.status }, 'licensor request status failed');
      throw new Error('licensor_unavailable');
    },
  };
}

/** "+201012345678" → "+20•••••••678" */
export function phoneHint(phone) {
  if (!phone) return null;
  return `${phone.slice(0, 3)}${'•'.repeat(Math.max(3, phone.length - 6))}${phone.slice(-3)}`;
}

/** Accepts +<country><number> or a local Egyptian mobile (01xxxxxxxxx). */
export function normalizePhone(input) {
  const digits = String(input ?? '').replace(/[\s\-().]/g, '');
  if (/^\+[1-9]\d{7,14}$/.test(digits)) return digits;
  if (/^00[1-9]\d{7,14}$/.test(digits)) return `+${digits.slice(2)}`;
  if (/^0(10|11|12|15)\d{8}$/.test(digits)) return `+20${digits.slice(1)}`;
  return null;
}
