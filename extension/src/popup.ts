import {
  h,
  isOtpNeeded,
  keyTag,
  saveForm,
  send,
  tr,
  type Credentials,
  type EntrySummary,
  type Lang,
  type OtpNeeded,
  type PendingSave,
  type Status,
} from './shared';

/** The Darwish Pass server, built in (npm run build; DP_SERVER=… to build for another one). */
declare const __DP_SERVER__: string;
const SERVER_URL = __DP_SERVER__;

const app = document.getElementById('app')!;
let status: Status;
let lang: Lang = 'en';
const t = (k: Parameters<typeof tr>[1], v?: Record<string, string>) => tr(lang, k, v);

const serverUrl = () => status?.serverUrl || SERVER_URL;
const serverName = () => ({ server: '\u2066' + new URL(serverUrl()).host + '\u2069' });

/** The tab shows what an extension can't see: a wrong clock, blocked address, network sign-in page… */
const opensServer = (code: string) => code.startsWith('offline|') || code === 'offline' || code === 'server_down' || code.startsWith('http_');

/**
 * Nothing answered at the address the DNS gave. Cloudflare gives the site different addresses through different
 * DNS services, and some networks drop a few of them, so another DNS gets through where a retry never will.
 */
const isTimeout = (reason: string) => /TIMED_OUT|ADDRESS_UNREACHABLE/.test(reason);

/** A page can't link to browser settings; the extension has to open the tab. */
function dnsLink() {
  const b = h('button', { class: 'link', type: 'button' }, t('openDns'));
  const url = /\bEdg\//.test(navigator.userAgent) ? 'edge://settings/privacy/security' : 'chrome://settings/security';
  b.addEventListener('click', () => void chrome.tabs.create({ url }));
  return b;
}

/** What to do about the reason Chrome gave for stopping the request ("offline|ERR_…|/api/…"). */
function offlineText(reason: string): string {
  if (reason === 'ERR_INTERNET_DISCONNECTED') return t('errOfflineDevice');
  if (reason === 'HTTP_499') return t('errBlocked', serverName());
  if (/^HTTP_5/.test(reason)) return t('errServerDown', serverName());
  if (/CERT|SSL/.test(reason)) return t('errCert', serverName());
  if (/PROXY|TUNNEL|SOCKS/.test(reason)) return t('errProxy', serverName());
  if (/NAME_|DNS/.test(reason)) return t('errDns', serverName());
  if (/BLOCKED|DENIED|^HTTP_4/.test(reason)) return t('errRefused', serverName());
  if (isTimeout(reason)) return t('errTimeout', serverName());
  if (/RESET|CLOSED|REFUSED|UNREACHABLE|NETWORK_CHANGED|QUIC|HTTP2|EMPTY/.test(reason)) return t('errCut', serverName());
  return t('errOffline', serverName());
}

function errorText(code: string): string {
  if (code === 'invalid_credentials' || code === 'decrypt-failed' || code === 'bad-envelope') return t('errWrong');
  if (code.startsWith('offline|') || code === 'offline') return offlineText(code.split('|')[1] ?? '');
  if (code === 'offline_device') return t('errOfflineDevice');
  // Kaspersky answers 499 itself when it blocks an address or doesn't trust the certificate it sees.
  if (code === 'http_499') return t('errBlocked', serverName());
  if (code === 'server_down') return t('errServerDown', serverName());
  if (code === 'otp_wrong') return t('errOtpWrong');
  if (code === 'otp_expired' || code === 'otp_locked') return t('errOtpExpired');
  if (code === 'otp_resend_limited') return t('errOtpWait');
  if (code === 'otp_unavailable') return t('errOtpUnavailable');
  if (code === 'too_many_requests') return t('errTooMany');
  if (code === 'subscription_expired') return t('errSubEnded');
  if (code === 'signin_needed') return t('errSignInAgain');
  // Anything else: keep the reason visible, so a screenshot is enough to find the cause.
  return code && code !== 'error' ? `${t('errGeneric')} (${code.slice(0, 120)})` : t('errGeneric');
}

function render(...nodes: (Node | null)[]) {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  app.replaceChildren(...nodes.filter((n): n is Node => !!n));
}

function header(extra?: Node) {
  const langBtn = h('button', { class: 'ghost small', type: 'button' }, lang === 'ar' ? 'English' : 'عربي');
  langBtn.addEventListener('click', async () => {
    lang = lang === 'ar' ? 'en' : 'ar';
    await send({ type: 'setLang', lang });
    await start();
  });
  return h(
    'header',
    {},
    h('div', { class: 'brand' }, h('span', { class: 'mark' }), t('name'), h('small', { class: 'ver', dir: 'ltr' }, `v${chrome.runtime.getManifest().version}`)),
    h('div', { class: 'head-actions' }, langBtn, extra ?? null),
  );
}

function form(fields: HTMLInputElement[], submitText: string, onSubmit: (vals: string[]) => Promise<void>) {
  const err = h('p', { class: 'error', role: 'alert' });
  const btn = h('button', { class: 'primary', type: 'submit' }, submitText);
  const f = h(
    'form',
    {},
    ...fields.map((input) => h('label', {}, input.dataset.label ?? '', input)),
    err,
    btn,
  );
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    btn.disabled = true;
    btn.textContent = t('working');
    try {
      await onSubmit(fields.map((i) => i.value));
    } catch (ex) {
      const code = ex instanceof Error ? ex.message : 'error';
      err.textContent = errorText(code);
      // The exact reason, so a screenshot is enough to find the cause.
      const [, reason, path] = code.split('|');
      if (reason) err.append(h('small', { class: 'err-code', dir: 'ltr' }, path ? `${reason} (${path})` : reason));
      if (reason && isTimeout(reason)) err.append(dnsLink());
      else if (opensServer(code)) err.append(h('a', { href: serverUrl(), target: '_blank', rel: 'noopener' }, t('openServer', serverName())));
      btn.disabled = false;
      btn.textContent = submitText;
    }
  });
  return f;
}

function input(label: string, props: Record<string, unknown>) {
  const el = h('input', { ...props });
  el.dataset.label = label;
  return el;
}

/** Asked once, before anything else: what the extension reads, and where it goes. */
function agreeView() {
  const ok = h('button', { class: 'primary', type: 'button' }, t('agree'));
  ok.addEventListener('click', async () => {
    await send({ type: 'agree' });
    await start();
  });
  const later = h('button', { class: 'ghost small', type: 'button' }, t('notNow'));
  later.addEventListener('click', () => window.close());
  render(
    header(),
    h('h1', {}, t('agreeTitle')),
    h('p', { class: 'lead' }, t('agreeLead')),
    h('ul', { class: 'agree' }, h('li', {}, t('agreeForms')), h('li', {}, t('agreeVault', serverName())), h('li', {}, t('agreeAccount'))),
    h('p', { class: 'lead' }, t('agreeNever')),
    ok,
    h('div', { class: 'foot' }, h('a', { href: `${SERVER_URL}/privacy?lang=${lang}`, target: '_blank', rel: 'noopener' }, t('privacy')), later),
  );
  ok.focus();
}

async function signInView() {
  const { pending } = await activeTab();
  const email = input(t('email'), { type: 'email', value: status.email, required: true, dir: 'ltr', autocomplete: 'username' });
  const pw = input(t('master'), { type: 'password', required: true, dir: 'ltr', autocomplete: 'current-password' });
  render(
    header(),
    pendingNote(pending, 'pendingNoteSignIn'),
    form([email, pw], t('signIn'), async ([e, p]) => {
      const r = await send<unknown>({ type: 'login', serverUrl: SERVER_URL, email: e, password: p });
      if (isOtpNeeded(r)) return otpView(SERVER_URL, e, p, r);
      await start();
    }),
    h('p', { class: 'note' }, t('noAccount'), ' ', h('a', { href: `${SERVER_URL}/join/`, target: '_blank', rel: 'noopener' }, t('createAccount'))),
  );
  (status.email ? pw : email).focus();
}

function pendingNote(p: PendingSave | null, key: 'pendingNote' | 'pendingNoteSignIn') {
  return p ? h('p', { class: 'pending-note' }, t(key, { who: `⁦${p.username || '—'} @ ${p.host}⁩` })) : null;
}

/** Second sign-in step: the code sent on WhatsApp. The password stays only in this popup's memory. */
function otpView(serverUrl: string, email: string, password: string, ch: OtpNeeded) {
  const code = input(t('otpCode'), {
    type: 'text',
    inputmode: 'numeric',
    autocomplete: 'one-time-code',
    required: true,
    dir: 'ltr',
    maxlength: '8',
    class: 'otp',
  });
  code.addEventListener('input', () => (code.value = code.value.replace(/\D/g, '')));
  const trust = h('input', { type: 'checkbox', checked: true });
  const note = h('p', { class: 'note', role: 'status' });
  const resend = h('button', { class: 'ghost small', type: 'button' }, t('otpResend'));
  resend.addEventListener('click', async () => {
    note.textContent = '';
    try {
      await send({ type: 'resendOtp', serverUrl, challenge: ch.challenge });
      note.textContent = t('otpResent');
    } catch (ex) {
      note.textContent = errorText(ex instanceof Error ? ex.message : 'error');
    }
  });
  const back = h('button', { class: 'ghost small', type: 'button' }, t('back'));
  back.addEventListener('click', () => void start());
  const f = form([code], t('otpVerify'), async ([c]) => {
    try {
      await send({ type: 'loginOtp', serverUrl, email, password, challenge: ch.challenge, code: c, trust: trust.checked });
    } catch (ex) {
      code.value = '';
      code.focus();
      throw ex;
    }
    await start();
  });
  f.insertBefore(h('label', { class: 'check' }, trust, t('otpTrust')), f.querySelector('.error'));
  render(
    header(),
    h('div', { class: 'who' }, h('strong', {}, t('otpTitle')), h('span', {}, t('otpBody', { phone: '\u2066' + ch.phoneHint + '\u2069' }))),
    f,
    note,
    h('div', { class: 'foot' }, back, resend),
  );
  code.focus();
}

/** The page in front, and the login typed on it that is waiting to be saved (if any). */
async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const tabId = tab?.id ?? null;
  const pending = tabId != null ? await send<PendingSave | null>({ type: 'pendingSave', tabId }).catch(() => null) : null;
  return { tab, tabId, pending };
}

async function unlockView() {
  const { pending } = await activeTab();
  const pw = input(t('master'), { type: 'password', required: true, dir: 'ltr', autocomplete: 'current-password' });
  const out = h('button', { class: 'ghost small', type: 'button' }, t('signOut'));
  out.addEventListener('click', async () => {
    await send({ type: 'logout' });
    await start();
  });
  render(
    header(),
    h('div', { class: 'who' }, h('strong', {}, t('locked')), h('span', { dir: 'ltr' }, status.email)),
    pendingNote(pending, 'pendingNote'),
    form([pw], t('unlock'), async ([p]) => {
      const r = await send<unknown>({ type: 'unlock', password: p });
      if (isOtpNeeded(r)) return otpView(status.serverUrl, status.email, p, r);
      await start();
    }),
    h('div', { class: 'foot' }, out),
  );
  pw.focus();
}

async function copy(text: string, btn: HTMLElement) {
  await navigator.clipboard.writeText(text);
  const old = btn.title;
  btn.classList.add('done');
  btn.title = t('copied');
  setTimeout(() => {
    btn.classList.remove('done');
    btn.title = old;
  }, 1200);
}

const SVG = (d: string) =>
  `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON_USER = SVG('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>');
const ICON_COPY = SVG('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>');
const ICON_KEY = SVG('<circle cx="7.5" cy="12" r="3.5"/><path d="M11 12h10M18 12v3.5M21 12v2.5"/>');

function iconBtn(label: string, svg: string, onClick: (b: HTMLButtonElement) => void) {
  const b = h('button', { class: 'icon', type: 'button', title: label, 'aria-label': label });
  b.innerHTML = svg; // static, trusted markup
  b.addEventListener('click', () => onClick(b));
  return b;
}

function entryRow(e: EntrySummary, tabId: number | null, canFill: boolean) {
  // A protected entry asks for the master password once while this popup is open.
  let master: string | undefined;
  const li = h('li', {});
  const withMaster = (run: () => Promise<void>) => {
    if (!e.protected || master !== undefined) return void run().catch(() => undefined);
    if (li.querySelector('.ask')) return;
    const pw = h('input', { type: 'password', autocomplete: 'current-password', 'aria-label': t('master'), placeholder: t('master') });
    const err = h('p', { class: 'error', role: 'alert' });
    const ok = h('button', { class: 'fill', type: 'submit' }, t('confirm'));
    const form = h('form', { class: 'ask' }, h('small', {}, t('protectedAsk')), h('div', { class: 'ask-row' }, pw, ok), err);
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (!pw.value) return;
      ok.disabled = true;
      master = pw.value;
      try {
        await run();
        form.remove();
      } catch (x) {
        master = undefined;
        err.textContent = (x as Error).message === 'master_wrong' ? t('errMaster') : t('errGeneric');
        pw.select();
      } finally {
        ok.disabled = false;
      }
    });
    li.append(form);
    pw.focus();
  };
  const secret = () => send<Credentials>({ type: 'secret', id: e.id, master });
  const actions = h(
    'div',
    { class: 'row-actions' },
    iconBtn(t('copyUser'), ICON_USER, (b) => withMaster(async () => copy((await secret()).username, b))),
    iconBtn(t('copyPass'), ICON_KEY, (b) => withMaster(async () => copy((await secret()).password, b))),
  );
  if (canFill && tabId != null) {
    const fillBtn = h('button', { class: 'fill', type: 'button' }, t('fill'));
    fillBtn.addEventListener('click', () =>
      withMaster(async () => {
        await send({ type: 'fillTab', id: e.id, tabId, master });
        window.close();
      }),
    );
    actions.prepend(fillBtn);
  }
  const title = h('b', {}, e.title);
  if (e.protected) title.append(h('span', { class: 'lock', title: t('protectedEntry'), 'aria-label': t('protectedEntry') }, ' 🔒'));
  li.append(h('div', { class: 'row' }, h('div', { class: 'entry-text' }, title, h('small', { dir: 'ltr' }, e.username || e.place)), keyTag(e.label), actions));
  return li;
}

async function vaultView(flash?: string) {
  const { tab, tabId, pending } = await activeTab();
  // The login just typed on this page, not saved yet: the same choices as the page's save bar.
  const saveCard =
    pending && tabId != null
      ? h(
          'section',
          { class: 'save-card' },
          saveForm(lang, pending, {
            save: async (c) => {
              await send({ type: 'commitSave', ...c, tabId });
              await vaultView(t('saved'));
            },
            later: () => void send({ type: 'dismissSave', tabId }).then(() => vaultView(), () => vaultView()),
            never: () =>
              void send<string | null>({ type: 'neverSave', tabId }).then(
                (site) => vaultView(site ? tr(lang, 'neverAskDone', { site }) : undefined),
                () => vaultView(),
              ),
          }),
        )
      : null;
  const matches = tab?.url ? (await send<EntrySummary[] | null>({ type: 'matches', url: tab.url })) ?? [] : [];
  const lockBtn = h('button', { class: 'ghost small', type: 'button' }, t('lock'));
  lockBtn.addEventListener('click', async () => {
    await send({ type: 'lock' });
    await start();
  });

  const list = h('ul', { class: 'entries' });
  const showMatches = () =>
    list.replaceChildren(...(matches.length ? matches.map((m) => entryRow(m, tabId, true)) : [h('li', { class: 'empty' }, t('noMatches'))]));
  showMatches();

  const search = h('input', { type: 'search', placeholder: t('search'), class: 'search' });
  const listTitle = h('h3', {}, t('thisSite'));
  search.addEventListener('input', async () => {
    const q = search.value.trim();
    if (!q) {
      listTitle.textContent = t('thisSite');
      return showMatches();
    }
    listTitle.textContent = t('search').replace('…', '');
    const found = (await send<EntrySummary[] | null>({ type: 'search', q })) ?? [];
    const matchIds = new Set(matches.map((m) => m.id));
    list.replaceChildren(...found.map((f) => entryRow(f, tabId, matchIds.has(f.id))));
  });

  const genOut = h('code', { dir: 'ltr' });
  const genBtn = h('button', { class: 'ghost', type: 'button' }, t('generate'));
  const genCopy = iconBtn(t('copyPass'), ICON_COPY, (b) => copy(genOut.textContent ?? '', b));
  genCopy.hidden = true;
  genBtn.addEventListener('click', async () => {
    genOut.textContent = await send<string>({ type: 'generate' });
    genCopy.hidden = false;
  });

  // This site is on the "Don't ask again" list: say so, with the way back.
  const offers = webPage0(tab?.url) ? await send<{ site: string; off: boolean } | null>({ type: 'saveOffers', url: tab!.url! }).catch(() => null) : null;
  let saveOff: HTMLElement | null = null;
  if (offers?.off) {
    const again = h('button', { class: 'ghost small', type: 'button' }, t('askAgain'));
    again.addEventListener('click', async () => {
      await send({ type: 'askAgain', site: offers.site });
      saveOff?.remove();
    });
    saveOff = h('div', { class: 'save-off' }, h('span', {}, t('saveOffOn')), again);
  }

  const vaultLink = h('a', { href: status.vaultUrl, target: '_blank', rel: 'noopener' }, t('openVault'));
  const webPage = !!tab?.url && /^https?:/i.test(tab.url);
  const addBtn = webPage && tabId != null && !saveCard ? h('button', { class: 'ghost add', type: 'button' }, `+ ${t('addHere')}`) : null;
  const addSlot = h('div', {});
  addBtn?.addEventListener('click', async () => {
    addBtn.hidden = true;
    addSlot.replaceChildren(
      await addForm(tabId!, tab!.url!, () => {
        addSlot.replaceChildren();
        addBtn.hidden = false;
      }),
    );
  });
  render(
    header(lockBtn),
    saveCard,
    flash ? h('p', { class: 'flash', role: 'status' }, flash) : null,
    search,
    listTitle,
    list,
    addBtn,
    addSlot,
    h('div', { class: 'gen' }, genBtn, genOut, genCopy),
    saveOff,
    h('div', { class: 'foot' }, vaultLink),
  );
  if (!saveCard) search.focus();
  void send({ type: 'sync' }).catch(() => undefined);
}

const webPage0 = (url: string | undefined) => !!url && /^https?:/i.test(url);

/** "Add a login for this site": starts from what is typed in the page's login form, if anything. */
async function addForm(tabId: number, url: string, close: () => void) {
  const typed = (await chrome.tabs.sendMessage(tabId, { type: 'readForm' }, { frameId: 0 }).catch(() => null)) as {
    username: string;
    password: string;
  } | null;
  let host = url;
  try {
    host = new URL(url).host;
  } catch {
    /* keep the address as it is */
  }
  const title = input(t('title'), { value: host.replace(/^www\./, ''), dir: 'auto', required: true });
  const label = input(t('label'), { dir: 'auto', placeholder: t('labelHint') });
  const user = input(t('username'), { value: typed?.username ?? '', dir: 'ltr', autocomplete: 'off' });
  const pass = input(t('password'), { type: 'password', value: typed?.password ?? '', dir: 'ltr', required: true, autocomplete: 'new-password' });
  const f = form([user, pass, title, label], t('save'), async ([u, p, ti, la]) => {
    await send({ type: 'addEntry', tabId, username: u, password: p, title: ti, label: la });
    await vaultView(t('saved'));
  });
  const cancel = h('button', { class: 'ghost', type: 'button' }, t('cancel'));
  cancel.addEventListener('click', close);
  f.append(cancel);
  const card = h('section', { class: 'save-card' }, h('div', { class: 'save' }, h('h2', {}, t('addHere')), h('div', { class: 'sub' }, host)), f);
  setTimeout(() => (typed?.username ? pass : user).focus());
  return card;
}

async function start() {
  status = await send<Status>({ type: 'status' });
  lang = status.lang;
  if (!status.agreed) agreeView();
  else if (!status.configured) await signInView();
  else if (!status.unlocked) await unlockView();
  else await vaultView();
}

void start();
