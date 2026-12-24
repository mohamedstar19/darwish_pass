import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Words the site already uses as addresses. */
const TAKEN = new Set(['api', 'join', 's', 'r', 'get', 'downloads', 'fonts', 'privacy', 'delete-account', 'family']);

function vaultAddress(word) {
  const w = word.trim().replace(/^\/+|\/+$/g, '');
  if (!w) return '/app/';
  if (!/^[A-Za-z0-9_-]+$/.test(w) || TAKEN.has(w)) throw new Error('VAULT_PATH: use letters, digits, - and _ only, and not a word the site uses itself');
  return `/${w}/`;
}

/**
 * Runtime configuration. Everything can be set through environment variables;
 * tests pass overrides directly.
 */
export function loadConfig(overrides = {}) {
  const dataDir = overrides.dataDir ?? process.env.DATA_DIR ?? path.join(serverRoot, 'data');
  const inMemory = overrides.dbFile === ':memory:';
  if (!inMemory) mkdirSync(dataDir, { recursive: true });

  // Secret used for fake pre-login answers (so unknown e-mails look like real ones).
  let secret = overrides.secret ?? process.env.SERVER_SECRET;
  if (!secret) {
    const file = path.join(dataDir, 'server-secret');
    if (existsSync(file)) {
      secret = readFileSync(file, 'utf8').trim();
    } else {
      secret = randomBytes(32).toString('hex');
      writeFileSync(file, secret, { mode: 0o600 });
    }
  }

  return {
    port: Number(overrides.port ?? process.env.PORT ?? 3060),
    host: overrides.host ?? process.env.HOST ?? '127.0.0.1',
    dataDir,
    dbFile: overrides.dbFile ?? process.env.DB_FILE ?? path.join(dataDir, 'vault.db'),
    secret,
    // "open": anyone can create an account. "closed": only existing users can sign in.
    registration: overrides.registration ?? process.env.REGISTRATION ?? 'open',
    // Behind Cloudflare / nginx: read the client IP from CF-Connecting-IP / X-Forwarded-For.
    trustProxy: overrides.trustProxy ?? process.env.TRUST_PROXY === 'true',
    // Where the vault opens: /app/, or a word nobody can guess. With one set, the public site doesn't
    // link to the vault, /app/ leads to the public site, and only signed-in accounts are told the address.
    vaultPath: vaultAddress(overrides.vaultPath ?? process.env.VAULT_PATH ?? ''),
    // The web vault (built React app).
    webDist: overrides.webDist ?? process.env.WEB_DIST ?? path.join(serverRoot, '..', 'web', 'dist'),
    // The public landing site, served at /.
    siteDir: overrides.siteDir ?? process.env.SITE_DIR ?? path.join(serverRoot, '..', 'site'),
    sessionDays: Number(overrides.sessionDays ?? process.env.SESSION_DAYS ?? 30),
    // WhatsApp codes at sign-in (darwish-otp). Off until OTP_API_KEY is set.
    otpUrl: overrides.otpUrl ?? process.env.OTP_GATEWAY_URL ?? 'http://127.0.0.1:3020',
    otpApiKey: overrides.otpApiKey ?? process.env.OTP_API_KEY ?? '',
    trustDays: Number(overrides.trustDays ?? process.env.OTP_TRUST_DAYS ?? 30),
    // Subscriptions (licensor). Off until LICENSOR_PRODUCT_ID is set.
    licensorUrl: overrides.licensorUrl ?? process.env.LICENSOR_URL ?? 'http://127.0.0.1:3001',
    licensorProduct: overrides.licensorProduct ?? process.env.LICENSOR_PRODUCT_ID ?? '',
    // Where people get a licence key (shown in the app when the trial ends).
    subscribeUrl: overrides.subscribeUrl ?? process.env.SUBSCRIBE_URL ?? '',
    // Origins of the native apps' pages. The Android app (Capacitor) runs at https://localhost.
    appOrigins: overrides.appOrigins ?? (process.env.APP_ORIGINS ?? 'https://localhost').split(',').map((s) => s.trim()).filter(Boolean),
    // The vault's public address, for links in WhatsApp alerts. Empty: taken from the request.
    publicUrl: (overrides.publicUrl ?? process.env.PUBLIC_URL ?? '').replace(/\/+$/, ''),
    // Accounts that see the owner's dashboard. Ids, not e-mails: an e-mail could be registered by
    // somebody else once its account is deleted.
    adminIds: overrides.adminIds ?? (process.env.ADMIN_USER_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    // Times in WhatsApp alerts are written in this time zone.
    timeZone: overrides.timeZone ?? process.env.TIME_ZONE ?? 'Africa/Cairo',
    logger: overrides.logger ?? process.env.LOG_LEVEL ?? 'info',
  };
}
