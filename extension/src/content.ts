/**
 * Content script: finds login fields, offers the matching entries (all of them — three routers
 * with the same "admin" username show up as three choices with their location tags), fills the
 * one the user picks, and after a login asks how to save a new password.
 */
import { h, keyTag, saveForm, send, tr, type Credentials, type EntrySummary, type Lang, type PendingSave, type Status } from './shared';

const STYLE = `
:host { all: initial; }
* { box-sizing: border-box; font-family: 'IBM Plex Sans Arabic', system-ui, 'Segoe UI', sans-serif; }
.key-btn { position: fixed; z-index: 2147483646; width: 24px; height: 24px; border-radius: 6px; border: 0; padding: 0;
  background: #d9a441; color: #1d1606; cursor: pointer; display: grid; place-items: center; box-shadow: 0 1px 3px rgba(0,0,0,.3); }
.key-btn svg { width: 15px; height: 15px; }
.key-btn .n { position: absolute; top: -6px; inset-inline-end: -6px; min-width: 15px; height: 15px; border-radius: 8px; background: #0e2830;
  color: #fff; font-size: 10px; line-height: 15px; text-align: center; padding: 0 3px; }
.panel { position: fixed; z-index: 2147483647; width: 300px; max-height: 340px; overflow: auto; border-radius: 12px;
  background: #14303a; color: #e6eef0; box-shadow: 0 14px 34px rgba(0,0,0,.35); padding: 6px; font-size: 13px; }
.panel .head { padding: 6px 8px 8px; color: #9db6be; font-size: 12px; }
.entry { display: flex; align-items: center; gap: 8px; width: 100%; border: 0; background: transparent; color: inherit; text-align: start;
  padding: 8px; border-radius: 8px; cursor: pointer; font-size: 13px; }
.entry:hover, .entry:focus-visible { background: #1f4652; outline: none; }
.entry .txt { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.entry b { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.entry small { color: #9db6be; font-family: 'JetBrains Mono', ui-monospace, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: ltr; text-align: left; }
[dir=rtl] .entry small, [dir=rtl].bar .sub { text-align: right; }
.msg { padding: 10px 8px; color: #9db6be; }
.panel .actions { padding: 0 8px 8px; }
.dp-tag { --tag-bg: #f6d5cf; --tag-ink: #8e2a20; display: inline-flex; align-items: center; gap: 5px; padding: 1px 7px 1px 5px; flex: none;
  border: 1.5px solid var(--tag-ink); border-radius: 4px 9px 9px 4px; background: var(--tag-bg); color: var(--tag-ink); font-size: 11px; font-weight: 600;
  max-width: 120px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
[dir=rtl] .dp-tag { border-radius: 9px 4px 4px 9px; padding: 1px 5px 1px 7px; }
.dp-tag-hole { width: 6px; height: 6px; border-radius: 50%; border: 1.5px solid var(--tag-ink); background: #fff; flex: none; }
.bar { position: fixed; z-index: 2147483647; top: 12px; inset-inline-end: 12px; width: 360px; max-width: calc(100vw - 24px);
  background: #14303a; color: #e6eef0; border-radius: 14px; box-shadow: 0 18px 44px rgba(0,0,0,.4); padding: 14px; font-size: 13px;
  border-top: 4px solid #d9a441; }
.bar h2 { margin: 0 0 2px; font-size: 15px; }
.bar .sub { color: #9db6be; margin-bottom: 10px; direction: ltr; text-align: left; font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 12px; }
.bar .note { color: #c9d9de; background: #1d4350; padding: 8px 10px; border-radius: 8px; margin-bottom: 8px; line-height: 1.5; }
.opt { display: flex; align-items: center; gap: 8px; padding: 7px 8px; border-radius: 8px; cursor: pointer; }
.opt:hover { background: #1d4350; }
.opt input { accent-color: #d9a441; margin: 0; }
.opt span.t { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fields { display: grid; gap: 8px; margin: 6px 0 10px; }
.fields label { display: grid; gap: 3px; font-size: 12px; color: #9db6be; }
.fields input { width: 100%; padding: 7px 9px; border-radius: 8px; border: 1px solid #2a5563; background: #0e2830; color: #e6eef0; font-size: 13px; }
.fields input:focus { outline: 2px solid #86bfff; outline-offset: 0; }
.hint { font-size: 11px; color: #9db6be; }
.err { margin: 0 0 8px; color: #f2877b; font-size: 12px; }
.err:empty { display: none; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; }
.btn { border: 1px solid #2a5563; background: transparent; color: #e6eef0; border-radius: 8px; padding: 7px 14px; cursor: pointer; font-size: 13px; font-weight: 500; }
.btn.primary { background: #d9a441; border-color: #d9a441; color: #1d1606; font-weight: 600; }
.btn.never { border-color: transparent; color: #9db6be; padding-inline: 6px; margin-inline-end: auto; }
.btn.never:hover { color: #e6eef0; text-decoration: underline; }
.toast { position: fixed; z-index: 2147483647; bottom: 18px; inset-inline-end: 18px; background: #14303a; color: #e6eef0; padding: 9px 14px;
  border-radius: 10px; box-shadow: 0 10px 28px rgba(0,0,0,.35); font-size: 13px; }
`;

const KEY_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="7.5" cy="12" r="3.5"/><path d="M11 12h10M18 12v3.5M21 12v2.5"/></svg>';

let lang: Lang = 'en';
let host: HTMLElement | null = null;
let root: ShadowRoot | null = null;
let keyBtn: HTMLButtonElement | null = null;
let panel: HTMLElement | null = null;
let activeField: HTMLInputElement | null = null;
let lastFilledId: string | undefined;
let lastCapture = '';
/** What is typed is read only after the user agreed to it in the popup. */
let agreed = false;
interface Typed {
  field: HTMLInputElement;
  username: string;
  password: string;
}
/** The last login typed, remembered in case the form vanishes before we see a submit. */
let typed: Typed | null = null;

function ui(): ShadowRoot {
  if (root && host?.isConnected) return root;
  host = document.createElement('darwish-pass-ui');
  root = host.attachShadow({ mode: 'closed' });
  root.append(h('style', {}, STYLE));
  document.documentElement.append(host);
  return root;
}

// ---------- field detection ----------

function visible(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  if (r.width < 20 || r.height < 10) return false;
  const s = getComputedStyle(el);
  return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05;
}

const TEXTISH = new Set(['text', 'email', 'tel', '']);
const USERISH = /user|login|email|e-mail|account|name|ident|mail|phone|mobile|المستخدم|البريد/i;

function passwordFields(): HTMLInputElement[] {
  return [...document.querySelectorAll<HTMLInputElement>('input[type="password"]')].filter((el) => !el.disabled && visible(el));
}

/** The username field that belongs with a password field: closest text-like input before it. */
function usernameFor(pw: HTMLInputElement): HTMLInputElement | null {
  const scope: ParentNode = pw.form ?? document;
  const inputs = [...scope.querySelectorAll<HTMLInputElement>('input')].filter(
    (el) => TEXTISH.has((el.getAttribute('type') ?? '').toLowerCase()) && !el.disabled && !el.readOnly && visible(el),
  );
  const before = inputs.filter((el) => el.compareDocumentPosition(pw) & Node.DOCUMENT_POSITION_FOLLOWING);
  const named = before.filter((el) => el.autocomplete === 'username' || USERISH.test(`${el.name} ${el.id} ${el.placeholder} ${el.getAttribute('aria-label') ?? ''}`));
  return named.at(-1) ?? before.at(-1) ?? null;
}

function isLoginField(el: EventTarget | null): el is HTMLInputElement {
  if (!(el instanceof HTMLInputElement)) return false;
  if (el.type === 'password') return true;
  return passwordFields().some((pw) => usernameFor(pw) === el);
}

function setValue(el: HTMLInputElement, value: string) {
  el.focus();
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function fill(creds: Credentials, near: HTMLInputElement | null) {
  const pws = passwordFields();
  const pw = near?.type === 'password' ? near : pws.find((p) => !near || usernameFor(p) === near) ?? pws[0] ?? null;
  const user = pw ? usernameFor(pw) : near;
  if (user && creds.username) setValue(user, creds.username);
  if (pw && creds.password) setValue(pw, creds.password);
  // Some sites ask only for the username first (two-step logins).
  if (!pw && near && creds.username) setValue(near, creds.username);
}

// ---------- inline picker ----------

function closePanel() {
  panel?.remove();
  panel = null;
}

function hideKey() {
  keyBtn?.remove();
  keyBtn = null;
}

function place(el: HTMLElement, anchor: HTMLInputElement, below: boolean) {
  const r = anchor.getBoundingClientRect();
  const rtl = getComputedStyle(anchor).direction === 'rtl';
  if (below) {
    el.style.top = `${Math.min(r.bottom + 4, window.innerHeight - 60)}px`;
    el.style.left = `${Math.max(4, Math.min(rtl ? r.left : r.right - 300, window.innerWidth - 304))}px`;
  } else {
    el.style.top = `${r.top + (r.height - 24) / 2}px`;
    el.style.left = `${rtl ? r.left + 6 : r.right - 30}px`;
  }
}

async function showKey(field: HTMLInputElement) {
  activeField = field;
  let count: number | null = null;
  try {
    const list = await send<EntrySummary[] | null>({ type: 'matches' });
    count = list ? list.length : null;
  } catch {
    return; // extension reloaded or unavailable
  }
  if (activeField !== field) return;
  if (count === 0) return hideKey(); // unlocked and nothing saved here: stay out of the way
  const r = ui();
  hideKey();
  keyBtn = h('button', { class: 'key-btn', type: 'button', title: tr(lang, 'name') });
  keyBtn.innerHTML = KEY_SVG; // static, trusted markup
  if (count) keyBtn.append(h('span', { class: 'n' }, String(count)));
  keyBtn.addEventListener('mousedown', (e) => e.preventDefault());
  keyBtn.addEventListener('click', (e) => {
    if (!e.isTrusted) return;
    void openPanel(field);
  });
  place(keyBtn, field, false);
  r.append(keyBtn);
}

async function openPanel(field: HTMLInputElement) {
  closePanel();
  const r = ui();
  panel = h('div', { class: 'panel', dir: lang === 'ar' ? 'rtl' : 'ltr', role: 'listbox' });
  let list: EntrySummary[] | null = null;
  try {
    list = await send<EntrySummary[] | null>({ type: 'matches' });
  } catch {
    list = null;
  }
  if (list === null) {
    const signedIn = (await send<Status>({ type: 'status' }).catch(() => null))?.configured ?? true;
    const unlock = h('button', { class: 'btn primary', type: 'button' }, tr(lang, signedIn ? 'unlock' : 'signIn'));
    unlock.addEventListener('mousedown', (e) => e.preventDefault());
    unlock.addEventListener('click', async (e) => {
      if (!e.isTrusted) return;
      if (await openPopup(signedIn ? 'unlockHint' : 'signInHint')) {
        closePanel();
        hideKey();
      }
    });
    panel.append(
      h('div', { class: 'msg' }, h('b', {}, tr(lang, signedIn ? 'locked' : 'notSignedIn')), h('br'), tr(lang, signedIn ? 'unlockHint' : 'signInHint')),
      h('div', { class: 'actions' }, unlock),
    );
  } else if (!list.length) {
    panel.append(h('div', { class: 'msg' }, tr(lang, 'noMatches')));
  } else {
    panel.append(h('div', { class: 'head' }, `${tr(lang, 'name')} — ${tr(lang, 'pick')}`));
    for (const entry of list) {
      const btn = h(
        'button',
        { class: 'entry', type: 'button', role: 'option' },
        h('span', { class: 'txt' }, h('b', {}, entry.protected ? `${entry.title} 🔒` : entry.title), h('small', {}, entry.username || entry.place)),
        keyTag(entry.label),
      );
      btn.addEventListener('mousedown', (e) => e.preventDefault());
      btn.addEventListener('click', async (e) => {
        if (!e.isTrusted) return;
        if (entry.protected) {
          // Filled from the popup, after the master password.
          if (await openPopup('protectedHint')) {
            closePanel();
            hideKey();
          }
          return;
        }
        const creds = await send<Credentials | null>({ type: 'fill', id: entry.id }).catch(() => null);
        if (creds) {
          lastFilledId = entry.id;
          fill(creds, field);
        }
        closePanel();
        hideKey();
      });
      panel.append(btn);
    }
  }
  place(panel, field, true);
  r.append(panel);
}

document.addEventListener(
  'focusin',
  (e) => {
    const t = e.composedPath()[0];
    if (isLoginField(t)) void showKey(t);
  },
  true,
);
document.addEventListener(
  'mousedown',
  (e) => {
    if (host && e.composedPath().includes(host)) return;
    closePanel();
    if (!isLoginField(e.composedPath()[0])) hideKey();
  },
  true,
);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closePanel();
    hideKey();
  }
});
// The field went away (login done, SPA re-render): take the key button and picker with it.
new MutationObserver(() => {
  if (activeField && !activeField.isConnected) {
    activeField = null;
    closePanel();
    hideKey();
  }
  // A filled-in login form was taken off the page: most web apps do that once the sign-in
  // worked, including ones whose "button" is a plain element we can't recognise.
  if (typed && !typed.field.isConnected) {
    const values = typed;
    typed = null;
    capture(values);
  }
}).observe(document.documentElement, { childList: true, subtree: true });
window.addEventListener('scroll', () => {
  if (activeField && keyBtn) place(keyBtn, activeField, false);
  if (activeField && panel) place(panel, activeField, true);
}, true);

// ---------- capture + save ----------

/** The login the form holds now. On change-password forms the last field is the new password. */
function readForm(): Typed | null {
  const filled = passwordFields().filter((p) => p.value);
  if (!filled.length) return null;
  const field = filled.at(-1)!;
  return { field, username: usernameFor(filled[0])?.value.trim() ?? '', password: field.value };
}

function capture(values: Typed | null = agreed ? readForm() : null) {
  if (!values) return;
  const { username, password } = values;
  const key = `${location.href}|${username}|${password}`;
  if (key === lastCapture) return;
  lastCapture = key;
  void send({ type: 'capture', url: location.href, username, password, filledId: lastFilledId })
    .then((queued) => queued && watchForm(password))
    .catch(() => undefined);
}

let watching: ReturnType<typeof setInterval> | undefined;

/**
 * Web apps sign in without loading a new page: offer to save once the login form is gone or
 * emptied, however long the server takes (a page that does load anew asks on its own).
 */
function watchForm(password: string) {
  clearInterval(watching);
  const until = Date.now() + 20_000;
  watching = setInterval(() => {
    if (!passwordFields().some((p) => p.value === password)) {
      clearInterval(watching);
      if (window.top === window) void checkPending();
      else void send({ type: 'checkTop' }).catch(() => undefined); // the save bar lives in the top page
    } else if (Date.now() > until) clearInterval(watching);
  }, 400);
}

document.addEventListener(
  'input',
  (e) => {
    const t = e.composedPath()[0];
    if (agreed && t instanceof HTMLInputElement && isLoginField(t)) typed = readForm();
  },
  true,
);
document.addEventListener('submit', () => capture(), true);
document.addEventListener(
  'click',
  (e) => {
    const t = (e.composedPath()[0] as Element | null)?.closest?.('button, input[type="submit"], input[type="button"], [role="button"], a');
    if (t && passwordFields().some((p) => p.value)) capture();
  },
  true,
);
document.addEventListener(
  'keydown',
  (e) => {
    if (e.key === 'Enter' && e.target instanceof HTMLInputElement && isLoginField(e.target)) capture();
  },
  true,
);

function toast(text: string) {
  const t = h('div', { class: 'toast', dir: lang === 'ar' ? 'rtl' : 'ltr' }, text);
  ui().append(t);
  setTimeout(() => t.remove(), 2600);
}

/** Opens the toolbar popup to unlock; where the browser can't, says where the icon is. */
async function openPopup(hint: 'unlockHint' | 'signInHint' | 'protectedHint'): Promise<boolean> {
  const opened = await send<boolean>({ type: 'openPopup' }).catch(() => false);
  if (!opened) toast(tr(lang, hint));
  return opened;
}

let bar: HTMLElement | null = null;
let barShows = '';

function closeBar() {
  bar?.remove();
  bar = null;
  barShows = '';
}

/** Shows, swaps or closes the save bar to match the login waiting in the background. */
async function checkPending() {
  if (window.top !== window) return;
  const p = await send<PendingSave | null>({ type: 'pendingSave' }).catch(() => null);
  if (!p) return closeBar();
  const shows = JSON.stringify([!!p.locked, !!p.signedOut, p.host, p.username]);
  if (bar && shows === barShows) return; // keep what the user may be typing in it
  closeBar();
  const form = saveForm(lang, p, {
    save: async (c) => {
      await send({ type: 'commitSave', ...c });
      closeBar();
      toast(tr(lang, 'saved'));
    },
    later: () => {
      void send({ type: 'dismissSave' }).catch(() => undefined);
      closeBar();
    },
    never: () => {
      void send<string | null>({ type: 'neverSave' }).then(
        (site) => site && toast(tr(lang, 'neverAskDone', { site })),
        () => undefined,
      );
      closeBar();
    },
    unlock: () => void openPopup(p.signedOut ? 'signInHint' : 'unlockHint'),
  });
  bar = h('div', { class: 'bar', dir: lang === 'ar' ? 'rtl' : 'ltr', role: 'dialog' }, form);
  barShows = shows;
  ui().append(bar);
}

chrome.runtime.onMessage.addListener((msg: { type: string; id?: string; creds?: Credentials }, _sender, reply) => {
  // The vault was just unlocked, or the login was saved from the popup.
  if (msg?.type === 'checkPending') return void checkPending();
  if (msg?.type === 'agreed') return void (agreed = true);
  // The popup's "Add a login for this site" starts from what is typed in the form, if anything.
  if (msg?.type === 'readForm') {
    const v = readForm() ?? typed;
    return void reply(v ? { username: v.username, password: v.password } : null);
  }
  // Popup "Fill" button.
  if (msg?.type !== 'doFill' || !msg.creds) return;
  lastFilledId = msg.id;
  const target = isLoginField(document.activeElement) ? (document.activeElement as HTMLInputElement) : null;
  fill(msg.creds, target);
});

void send<Status>({ type: 'status' })
  .then((s) => {
    lang = s.lang;
    agreed = s.agreed;
    setTimeout(checkPending, 600);
  })
  .catch(() => undefined);
