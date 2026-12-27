# Darwish Pass

A self-hosted password manager: a web app that installs as a phone app (PWA), plus a Chrome/Edge extension for autofill. Arabic and English, light and dark.

**Every entry keeps its own password.** Ten routers that all use `admin` are ten separate entries, each with its own password and a location tag (Clinic, Home, Pharmacy…). Nothing is merged or overwritten because a username matches:

- Saving an entry with a username that already exists at the same address shows the existing entries. You still get a new entry.
- Importing a CSV keeps rows with the same username and a different password as separate entries. Only exact duplicates (same address, username and password) are skipped.
- When the extension sees a new password for a username you already have, it asks: **save as a new entry**, or **update** one entry that you choose. Nothing is updated unless you pick it.
- When several entries match a page, the extension lists all of them with their tags, and you pick one.
- The save prompt has **Don't ask again** for a site; the extension's popup on that site shows it with **Ask again**. The extension never offers to save on the Darwish Pass site itself, where the password typed is the master password.

## What's inside

| Folder | What it is |
| --- | --- |
| `server/` | Node + Fastify API with SQLite (`node:sqlite`). It stores only encrypted records, and serves the landing site at `/`, sign-up at `/join/` and the vault at `/app/` or at a secret address (`VAULT_PATH`). |
| `site/` | The public landing page (Arabic and English). `site/build.mjs` copies fonts and icons and packs the extension zip. |
| `web/` | React app (PWA): vault, editor, generator, security report, import/export, settings. |
| `extension/` | Chrome/Edge extension (Manifest V3): fills in passwords, saves them, generates passwords. |
| `mobile/` | Android app: the web vault packed with Capacitor, plus an Android autofill service (`mobile/android/app/src/main/java/com/darwishtech/pass/autofill/`). |

Features:

- Entry types: website login, device/router (host, port, model, MAC), Wi-Fi, phone lock, secure note, card. Every type has a location/client tag, custom fields and a 2FA (TOTP) code.
- Phone locks: a phone's PIN or password and its unlock pattern, drawn on a 3×3 pad that follows Android's own rules and played back dot by dot. For the day somebody forgets the lock: they open the vault on any other phone or computer. The WhatsApp code would arrive on the locked phone, so after the master password the recovery code can take its place (this counts as one sign-in, never makes the device trusted, and sends its own alert). Someone who doesn't have the vault's link gets it at `/join/#find` with their e-mail and recovery code. These entries are protected from the start, and stored as notes with `lock: 'phone'`, because apps released before them go blank on an entry type they don't know.
- Trusted family: a card (link, QR code and a 160-bit code) for somebody who may open the vault if its owner dies. It opens nothing by itself. Whoever holds it asks at `/family/`, the owner gets a WhatsApp message at once and every day, with a link that refuses, and a bar in the vault. Only when nobody refuses for the time the owner chose (1, 3, 7, 14 or 30 days) does it open, to read and save a copy, never to change. A refused request can be repeated after a day. The owner can close an opened vault again and remove a card at any time.
- Password generator: presets for websites, routers (starts with a letter, no confusable characters), Wi-Fi and maximum strength. Also passphrases and PINs. It keeps a history of generated passwords.
- Security report: weak, reused and old passwords, look-alike entries that need a tag, devices still on factory passwords (admin/admin, the username as password…), sign-in pages without HTTPS, passwords past their change reminder, and cards that end soon. A breach check runs through Have I Been Pwned using k-anonymity, so only 5 characters of a hash leave the device.
- Secure share links: send one entry to someone who doesn't use Darwish Pass. The entry is encrypted in the browser with a key that sits only in the link's `#` part, which browsers never send to a server. You choose how long the link lasts (1 hour to 30 days) and how many times it opens (1 to 100); after that the server deletes it. Send it on WhatsApp in one tap, see your open links in Settings and cancel any of them.
- Wi-Fi QR code: guests scan it with the phone camera to join the network.
- Handover sheet: a printable page with every Wi-Fi network, device and login under one location/client tag (Wi-Fi QR codes included). Made for handing a site over to a client or a colleague.
- Protected entries: ask for the master password again before showing, copying, editing or sharing an entry. The extension asks too, the page's own fill list sends you to the popup, and Android autofill leaves these entries out.
- Change reminders: every 30, 90, 180 or 365 days per entry, shown in the entry and in the security report.
- Password history for every entry (last 15 passwords).
- Import from Google Password Manager, Bitwarden, LastPass, Firefox or any CSV. Routers and other devices (IP addresses, local names, makers' setup addresses such as tplinkwifi.net) go under Devices & routers; entries imported as website accounts before this get a one-tap move. Export to CSV or to an encrypted backup file.
- WhatsApp sign-in alerts: with a confirmed WhatsApp number, every sign-in, master-password reset and master-password change sends a message to that number. It says which device it was (computer or phone, system, browser or app), when and from which IP and country, with a "not you?" link that signs that device out and makes remembered devices ask for the WhatsApp code again. The device is described only from known system and browser names, so nothing a client sends reaches the message as text. On by default, with a switch in Settings and a **Send a test message** button (3 an hour). Opening the vault on a device that is already signed in happens on the device and sends nothing. Messages go through darwish-otp's `POST /v1/messages/send`, which must be allowed for the client in its dashboard; if it isn't, sign-in still works and no message is sent.
- Subscriptions through your licence server (licensor): every new account gets a 14-day free trial and files an activation request there, with the customer's name and e-mail and the trial's end date, so each new customer shows in licensor's activation requests with its new-request alert. Approve the request there with a duration and the account switches to that licence on its own, with no key to type; the customer sees the request number in Settings meanwhile. A rejected request leaves the trial running. If licensor is busy or down, the request is sent at the next check, and nobody is locked out by an outage. A licence key typed in Settings still works too.
- Owner's dashboard: the accounts listed in `ADMIN_USER_IDS` see a **Dashboard** page in the vault with every customer (name, e-mail, WhatsApp number, subscription, number of entries, signed-in devices, joined, last active), search and filters, and how many times the Android app and the extension were downloaded, per version. It is view only, the server checks the account on every request, and it can't show anything from inside a vault: the server holds that only encrypted.
- Auto-lock, clipboard auto-clear, trash with a 30-day restore, a list of signed-in devices that you can revoke one by one, and a recovery code.
- Works offline from an encrypted local copy.

## Security model

- The master password never leaves the device. Argon2id (64 MiB, 3 passes) turns it into a key, and HKDF splits that into a login key and an encryption key.
- A random 256-bit vault key encrypts every record with AES-256-GCM. The server stores only ciphertext and a scrypt hash of the login key.
- The recovery code (shown once when you create the account) can also unwrap the vault key. Without the master password or the recovery code, the data cannot be read, by the server or by anyone.
- A family card's code unwraps its own copy of the vault key. The code is made in the owner's browser and only a hash of a key derived from it is stored, so the server can match a card but not open the vault with it. The server holds back that wrapped key and the records until the waiting time is over: the wait is enforced by the server, the secrecy by the encryption. Family codes and recovery codes are derived separately, so one never works as the other.
- The extension keeps the unlocked key only in memory and in `chrome.storage.session` (RAM, cleared when the browser closes). A page gets a password only after you pick an entry, and only if that entry belongs to that page's address. Router/IP entries must match host and port exactly.

## Development

Requires Node 22.5 or newer.

```powershell
npm install
```

```powershell
npm run dev:server
```

```powershell
npm run dev:web
```

The web dev server proxies `/api` to the API on port 3060.

```powershell
npm test
```

`npm test` runs the server API tests, the web unit tests (crypto, generator, TOTP RFC vectors, same-username rules, import) and the extension tests. The extension tests run the real background worker against a real server.

```powershell
npm run build
```

`npm run build` writes `web/dist` (the vault; its files are served under `/app/`), `extension/dist`, and the generated files in `site/` (fonts, icons, the extension zip). Downloads carry their version: `node site/build.mjs` packs the extension as `downloads/darwish-pass-extension-<version>.zip` (the folder inside keeps one name, so Chrome keeps the same extension) and publishes the newest `mobile/out/DarwishPass-<version>-…apk` as `downloads/DarwishPass-<version>.apk`. The landing page shows each version next to its download button, and the old fixed addresses (`darwish-pass.apk`, `darwish-pass-extension.zip`) redirect to the current files. The buttons go through `/get/<file>`, which adds one to that day's count and sends the browser on to the file; a repeated click, a crawler or a link preview isn't counted, and nothing about who downloaded is kept.

`extension/test/browser-check.mjs` loads the built extension into a real Chromium or Edge and signs in from its popup against a server with a made-up account (the comment at its top says how to run it). Run it after changing the manifest or the crypto: browser rules such as the extension's Content Security Policy only show up there.

To try the extension's in-page UI without installing it, run `node extension/test/harness-server.mjs` and open `http://127.0.0.1:3061/` (login page) or `/popup`. The page uses a mocked background.

## Android app

The app is the same vault (built with `vite build --mode app`, talking to `https://pass.darwish-tech.com`; change it with `VITE_API_BASE`) plus an Android autofill service:

- **Fill:** under a sign-in field in any app or in a browser, Android shows "Unlock Darwish Pass". After the fingerprint or screen lock it lists every entry for that app or site. Entries with the same username stay separate, each with its own password. "Search Darwish Pass…" lets you pick any entry and remember it for that app.
- **Save:** after you type a password somewhere, Android offers "Save to Darwish Pass". The vault then asks: save as a new entry, or update one of the entries with that username. It never overwrites one by itself. The phone's own lock screens and PINs in Android's settings are left out of filling and saving; Wi-Fi passwords there still fill.
- **The phone's copy:** turning on autofill in Settings stores the sign-in entries on the phone, encrypted with a key in the Android Keystore that opens only after the fingerprint or screen lock. Turning it off (or signing out) deletes it. Websites are matched only inside known browsers; inside other apps the match is by package name, from addresses like `androidapp://com.app` or `android://<hash>@com.app/` (how Google Password Manager exports app accounts). An app's address never counts as a website.
- **Open with a fingerprint or face:** offered once after the master password, and in Settings. The vault's keys (never the master password) stay on the phone, sealed with an Android Keystore key that opens for one use after a fingerprint or face Android counts as strong (`.../pass/unlock/UnlockPlugin.java`, `web/src/native/quick-unlock.ts`). The phone's PIN doesn't open it. Adding a fingerprint or face to the phone retires the key, and the master password is needed again. On many phones only the fingerprint works, because their face unlock isn't strong enough for Android to offer it to apps.
- **Saving files:** exports, backups and the recovery code are saved through Android's own "save to" screen (`.../pass/files/FilesPlugin.java`), so the user picks the place. The content is handed over only after that, because Android keeps the details of the call that opens another screen. The app doesn't print.

Build (needs Android Studio's JDK and SDK; `mobile/scripts/gradle.mjs` finds them):

```
npm run sync -w mobile     # build the app copy of the vault and copy it into Android
npm run apk -w mobile      # debug APK: mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

The site's APK is the release build (`npm run apk:release -w mobile`), signed with `apksigner`. Always use the same key: a phone refuses an update signed with another one.

**Google Play** gets a bundle signed with an upload key of its own. Create the key once with `mobile/scripts/make-play-key.ps1` (it asks for a password and keeps it in your Windows environment), and back up `mobile/keys/`. Then `mobile/scripts/build-play.ps1` writes `mobile/out/play/DarwishPass-play-<version>.aab`. `mobile/store/` holds the pictures, `listing.md` with every text and answer Play Console asks for, and `play-steps.md` (both in Arabic). Play signs its copy with Google's key, so it can't be installed over the site's copy.

Google Play has two rules the code follows: the app shows no link to a way of paying outside Play, and it links to the privacy policy. `site/delete-account.html`, served at `/delete-account`, tells people how to delete their account without the app.

Chrome on Android uses another app's autofill only after you turn it on: Chrome → Settings → Autofill services → "Autofill using another service", then restart Chrome.

The API accepts the app's origin (`https://localhost`) through `APP_ORIGINS` (default `https://localhost`).

## Install the extension (Chrome or Edge)

1. Run `npm run build`.
2. Open `chrome://extensions` (or `edge://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension/dist` folder.
4. Click the Darwish Pass icon and sign in with your email and master password. The server address is built in: `https://pass.darwish-tech.com`, or `DP_SERVER=https://… npm run build -w extension` for another server.
5. Sign in to a website. The extension asks whether to save the password, also while the vault is locked or before you have signed in to the extension (it waits five minutes for you to unlock). It can't tell a sign-in on some sites: there, use **Add a login for this site** in the extension's window.

### Chrome Web Store

`npm run build -w extension` also writes the store's package, `extension/out/darwish-pass-chrome-web-store-<version>.zip`: the same code without the `webRequest` permission, which only names the reason when the server can't be reached. `extension/store/` holds the screenshots, the promo tiles and `listing.md` (in Arabic), with every text the store asks for and the steps to publish. The privacy policy the store links to is `site/privacy.html`, served at `/privacy`; change it whenever the extension handles new data.

On its first screen the extension says what it reads and where that goes. Until the user agrees, it reads no login and doesn't sign in.

## Deploy on your own server

It runs under PM2 on a Linux server, published through a Cloudflare Tunnel (or any reverse proxy that handles HTTPS).

1. Check that port 3060 is still free. If it is taken, pick another port and change `PORT` in `ecosystem.config.cjs`.

   ```bash
   ss -ltn | grep ':3060 '
   pm2 jlist | grep -o '"PORT":"\?[0-9]*' | sort -u
   ```

2. Copy the project to the server, for example to `~/darwish-pass` (git or rsync, without `node_modules`), then install and build:

   ```bash
   cd ~/darwish-pass
   node -v
   npm ci
   npm run build -w web
   ```

   If `node -v` shows a version below 22.13, uncomment `node_args: '--experimental-sqlite'` in `ecosystem.config.cjs`.

3. Start it and save the process list:

   ```bash
   pm2 start ecosystem.config.cjs
   pm2 save
   curl -s http://127.0.0.1:3060/api/health
   ```

4. In the Cloudflare dashboard, go to Networking → Tunnels → your tunnel → Routes → Published application. Add `pass.darwish-tech.com` → `http://localhost:3060`. Point it at the app's own port, not at another web server on port 80.
5. Give the vault an address nobody can guess. Make a word and put it in `.env` next to `ecosystem.config.cjs` (never in git), then restart:

   ```bash
   echo "VAULT_PATH=$(node -p "require('crypto').randomBytes(16).toString('hex')")" >> .env
   pm2 restart ecosystem.config.cjs --only darwish-pass --update-env
   ```

   The vault then opens only at `https://pass.darwish-tech.com/<word>/`. The public site doesn't link to it, `/app/` leads to the public site, and the server tells the address only to signed-in accounts: in Settings, in the recovery kit, in the extension's **Open vault** link, and as a button on the public site in a browser that is signed in. New customers sign up at `/join/` or in the Android app. To change the address, change the word and restart: signed-in devices pick up the new one by themselves. Treat this as a curtain, not a lock: the apps need the API to stay reachable, so the master password and the WhatsApp code are what keep people out. Without `VAULT_PATH` the vault is at `/app/`.
6. Create your account at `/join/`. Save the recovery kit somewhere safe.
7. Close sign-ups: set `REGISTRATION: 'closed'` in `ecosystem.config.cjs`, then:

   ```bash
   pm2 restart darwish-pass --update-env
   pm2 save
   ```

If the new subdomain does not resolve from the LAN right away, test it with `curl --resolve pass.darwish-tech.com:443:<IP from 8.8.8.8> https://pass.darwish-tech.com/api/health` before you assume the route is broken.

To see the owner's dashboard, put your account's id in `.env` next to `ecosystem.config.cjs` as `ADMIN_USER_IDS=<id>` (several are separated by commas) and restart. It is the account's id and not its e-mail, so nobody gets the dashboard by registering an address you once used. To find it, run this in the project's folder:

```bash
node -e "const {DatabaseSync}=require('node:sqlite');console.table(new DatabaseSync('server/data/vault.db',{readOnly:true}).prepare('SELECT id, email FROM users').all())"
```

WhatsApp alerts link to `PUBLIC_URL` (set in `ecosystem.config.cjs`) and show the time in `TIME_ZONE` (default `Africa/Cairo`).

Data lives in `server/data/`: `vault.db` holds encrypted records, and `server-secret` holds a random key used to hide whether an email has an account. Back up the whole folder, for example to a NAS.

On a phone, open the vault's address and tap **Install app** (Android, or Chrome/Edge on desktop). On iPhone, tap Share, then **Add to Home Screen**.

**Updating the live copy:** run `npm run build` locally, then copy `server/`, `web/dist/`, `site/` and the root files to `~/darwish-pass` on the server (never `server/data/`), and run `pm2 restart darwish-pass`.

## Roadmap

- **iPhone autofill.** A Credential Provider extension, with the same rule as Android: one entry per password, and you choose which entry to update.
- **Play Store release** of the Android app: the closed test with 12 testers for 14 days, then production.
- **Firefox extension.** Same code, with a Firefox-specific manifest.
- Two-step sign-in for the account itself (TOTP), on top of the master password.
- Sharing chosen entries with family or staff day to day (per-entry keys encrypted to each person's public key).
- Passkeys support.
