// Messages between the popup, content scripts and the background service worker.

export interface EntrySummary {
  id: string;
  title: string;
  label?: string;
  username?: string;
  type: string;
  place: string;
  exact: boolean;
  /** Marked in the vault: the master password is asked before its secrets leave. */
  protected?: boolean;
}

export interface Status {
  /** The user agreed to what the extension does with their data. Until then it handles no login. */
  agreed: boolean;
  configured: boolean;
  unlocked: boolean;
  serverUrl: string;
  /** The vault's address on the web. */
  vaultUrl: string;
  email: string;
  lang: Lang;
}

export interface PendingSave {
  host: string;
  username: string;
  suggestedTitle: string;
  same: EntrySummary[]; // entries with this username at this address
  defaultUpdateId: string | null;
  /** The vault is locked: the login is kept for a few minutes and offered again once it is unlocked. */
  locked?: boolean;
  /** Locked because nobody has signed in to the extension yet. */
  signedOut?: boolean;
}

/** What the user chose in the save form. */
export interface SaveChoice {
  mode: 'new' | 'update';
  id?: string;
  title?: string;
  label?: string;
}

export interface Credentials {
  username: string;
  password: string;
  totp?: string;
}

export type Msg =
  | { type: 'status' }
  | { type: 'agree' }
  | { type: 'login'; serverUrl: string; email: string; password: string }
  | { type: 'loginOtp'; serverUrl: string; email: string; password: string; challenge: string; code: string; trust: boolean }
  | { type: 'resendOtp'; serverUrl: string; challenge: string }
  | { type: 'unlock'; password: string }
  | { type: 'lock' }
  | { type: 'logout' }
  | { type: 'setLang'; lang: Lang }
  | { type: 'sync' }
  | { type: 'matches'; url?: string }
  | { type: 'search'; q: string }
  | { type: 'secret'; id: string; master?: string }
  | { type: 'fill'; id: string }
  | { type: 'fillTab'; id: string; tabId: number; master?: string }
  | { type: 'capture'; url: string; username: string; password: string; filledId?: string; generated?: boolean }
  // tabId: only the popup names a tab; a page always gets its own tab's login.
  | { type: 'pendingSave'; tabId?: number }
  | ({ type: 'commitSave'; tabId?: number } & SaveChoice)
  | { type: 'dismissSave'; tabId?: number }
  // "Don't ask again" for the waiting login's site; the popup shows and undoes it per site.
  | { type: 'neverSave'; tabId?: number }
  | { type: 'saveOffers'; url: string }
  | { type: 'askAgain'; site: string }
  | { type: 'openPopup' }
  | { type: 'checkTop' }
  | { type: 'addEntry'; tabId: number; username: string; password: string; title: string; label: string }
  | { type: 'generate' }
  // The same, asked for from a password field on a page.
  | { type: 'suggest'; length: number; symbols: boolean };

/** master: the page is Darwish Pass itself, whose master password is never saved. */
export interface Suggestion {
  password: string;
  master: boolean;
}

export type Lang = 'ar' | 'en';

/** What 'login' (and 'unlock', after a master password change) answers when a WhatsApp code is needed. */
export interface OtpNeeded {
  otpRequired: true;
  challenge: string;
  phoneHint: string;
}
export const isOtpNeeded = (r: unknown): r is OtpNeeded => !!r && typeof r === 'object' && (r as OtpNeeded).otpRequired === true;

/** Send a message to the background worker; rejects with the background's error code. */
export async function send<T>(msg: Msg): Promise<T> {
  const res = (await chrome.runtime.sendMessage(msg)) as { ok: boolean; result?: T; error?: string } | undefined;
  if (!res?.ok) throw new Error(res?.error ?? 'error');
  return res.result as T;
}

const en = {
  name: 'Darwish Pass',
  server: 'Server address',
  email: 'Email',
  master: 'Master password',
  signIn: 'Sign in',
  unlock: 'Unlock',
  lock: 'Lock',
  signOut: 'Sign out',
  locked: 'Vault locked',
  unlockHint: 'Click the Darwish Pass icon in the toolbar to unlock.',
  thisSite: 'For this site',
  noMatches: 'No saved entries for this site.',
  search: 'Search the vault…',
  fill: 'Fill',
  copyUser: 'Copy username',
  copyPass: 'Copy password',
  copied: 'Copied',
  generate: 'Generate a password',
  genAnother: 'Generate another',
  genLength: 'Length',
  genSymbols: 'Symbols (!@#)',
  genUse: 'Use this password',
  genSaveHint: 'When you send the form, Darwish Pass offers to save it.',
  genMasterNote: 'For the master password of a new vault. Darwish Pass doesn’t save it anywhere: write it down before you use it.',
  openVault: 'Open web vault',
  working: 'Checking…',
  errWrong: 'Wrong email or master password.',
  errOffline: 'This device can’t connect to {server}. Open it in a tab to see the reason.',
  errOfflineDevice: 'This device isn’t connected to the internet.',
  errServerDown: '{server} isn’t answering right now. Try again in a minute.',
  errBlocked: 'The antivirus on this device is blocking {server}. Add it to the antivirus’s trusted addresses, then try again.',
  errCert: 'This device doesn’t accept the security certificate of {server}. Check its date and time, then the antivirus’s web protection.',
  errProxy: 'The proxy or VPN on this device can’t reach {server}. Turn it off and try again.',
  errDns: 'This device can’t find the address of {server}. Try another network, or change the DNS to 8.8.8.8.',
  errRefused: 'Something on this device is blocking {server}: the antivirus, a browser policy or another extension.',
  errCut: 'The network cut the connection to {server}. Try another network, such as your phone’s hotspot.',
  errTimeout: 'No answer from {server}. Some networks block the address that DNS services such as 1.1.1.1 give for it. In the browser’s security settings, set “Use secure DNS” to “Google (Public DNS)”, then try again.',
  openServer: 'Open {server}',
  openDns: 'Open the DNS setting',
  errGeneric: 'Something went wrong. Try again.',
  saveTitle: 'Save this password?',
  saveFor: 'for {host}',
  saveNew: 'Save as a new entry',
  update: 'Update',
  title: 'Name',
  label: 'Location / client',
  labelHint: 'Tells apart entries with the same username.',
  save: 'Save',
  notNow: 'Not now',
  neverAsk: 'Don’t ask again',
  neverAskDone: 'Darwish Pass won’t offer to save passwords on {site}.',
  saveOffOn: 'Not offering to save passwords on this site.',
  askAgain: 'Ask again',
  saved: 'Saved to Darwish Pass',
  lockedSave: 'Your vault is locked. Unlock it to save this password.',
  unlockToSave: 'Unlock to save',
  pendingNote: 'After you unlock, you can save the password you just typed for {who}.',
  pendingNoteSignIn: 'After you sign in, you can save the password you just typed for {who}.',
  signedOutSave: 'You aren’t signed in to Darwish Pass. Sign in to save this password.',
  signInToSave: 'Sign in to save',
  notSignedIn: 'Not signed in',
  signInHint: 'Click the Darwish Pass icon in the toolbar to sign in.',
  addHere: 'Add a login for this site',
  username: 'Username',
  password: 'Password',
  cancel: 'Cancel',
  sameNote: 'This username already has entries here. Pick the one to update, or keep it as a new entry — nothing is replaced unless you choose it.',
  pick: 'Choose an entry',
  otpTitle: 'Enter the WhatsApp code',
  otpBody: 'We sent a code on WhatsApp to {phone}.',
  otpCode: 'Code',
  otpTrust: 'Don’t ask again on this browser for 30 days',
  otpVerify: 'Confirm',
  otpResend: 'Send the code again',
  otpResent: 'A new code is on its way.',
  back: 'Back',
  errOtpWrong: 'That code is wrong. Check the latest WhatsApp message.',
  errOtpExpired: 'This code can’t be used any more. Sign in again to get a new one.',
  errOtpWait: 'Wait a little before asking for another code.',
  errOtpUnavailable: 'WhatsApp codes can’t be sent right now. Try again in a few minutes.',
  errTooMany: 'Too many attempts. Wait a few minutes and try again.',
  errSubEnded: 'Your subscription has ended, so nothing can be saved. Open the web vault to renew it.',
  errSignInAgain: 'Sign in again to continue.',
  protectedEntry: 'Protected entry',
  protectedAsk: 'Enter your master password to use this entry.',
  protectedHint: 'This entry is protected. Click the Darwish Pass icon in the toolbar to fill it.',
  errMaster: 'That master password is wrong.',
  confirm: 'Continue',
  agreeTitle: 'Before you start',
  agreeLead: 'To fill in and save passwords, Darwish Pass uses this data:',
  agreeForms: 'Login forms on the pages you open: the page’s address, the username and the password. A login is saved only when you choose Save.',
  agreeVault: 'What you save is encrypted on this device, then stored on {server}. The server can’t read it.',
  agreeAccount: 'Your email, device type and IP address: to sign you in, list your devices and warn you about new sign-ins.',
  agreeNever: 'It keeps no browsing history, and your data is never sold or used for ads.',
  agree: 'Agree and continue',
  privacy: 'Privacy policy',
  noAccount: 'No account yet?',
  createAccount: 'Create your vault',
};
type Dict = typeof en;
const ar: Dict = {
  name: 'درويش باس',
  server: 'عنوان الخادم',
  email: 'البريد الإلكتروني',
  master: 'كلمة المرور الرئيسية',
  signIn: 'تسجيل الدخول',
  unlock: 'فتح الخزنة',
  lock: 'قفل',
  signOut: 'تسجيل الخروج',
  locked: 'الخزنة مقفلة',
  unlockHint: 'اضغط أيقونة درويش باس في شريط المتصفح لفتح الخزنة.',
  thisSite: 'لهذا الموقع',
  noMatches: 'لا توجد عناصر محفوظة لهذا الموقع.',
  search: 'ابحث في الخزنة…',
  fill: 'ملء',
  copyUser: 'نسخ اسم المستخدم',
  copyPass: 'نسخ كلمة المرور',
  copied: 'تم النسخ',
  generate: 'توليد كلمة مرور',
  genAnother: 'توليد كلمة مرور أخرى',
  genLength: 'الطول',
  genSymbols: 'رموز (!@#)',
  genUse: 'استخدم كلمة المرور هذه',
  genSaveHint: 'عند إرسال النموذج يعرض عليك درويش باس حفظها.',
  genMasterNote: 'تصلح ككلمة مرور رئيسية لخزنة جديدة. درويش باس لا يحفظها في أي مكان، فاكتبها عندك قبل استخدامها.',
  openVault: 'فتح الخزنة على الويب',
  working: 'جارٍ التحقق…',
  errWrong: 'البريد الإلكتروني أو كلمة المرور الرئيسية غير صحيحة.',
  errOffline: 'هذا الجهاز لا يستطيع الاتصال بـ {server}. افتحه في تبويب لمعرفة السبب.',
  errOfflineDevice: 'هذا الجهاز غير متصل بالإنترنت.',
  errServerDown: '{server} لا يستجيب الآن. حاول مرة أخرى بعد دقيقة.',
  errBlocked: 'برنامج الحماية على هذا الجهاز يحجب {server}. أضفه إلى العناوين الموثوقة في برنامج الحماية، ثم حاول مرة أخرى.',
  errCert: 'هذا الجهاز لا يقبل شهادة الأمان الخاصة بـ {server}. راجع التاريخ والوقت، ثم حماية الويب في برنامج الحماية.',
  errProxy: 'البروكسي أو الـ VPN على هذا الجهاز لا يصل إلى {server}. أوقفه وحاول مرة أخرى.',
  errDns: 'هذا الجهاز لا يجد عنوان {server}. جرّب شبكة أخرى، أو غيّر الـ DNS إلى 8.8.8.8.',
  errRefused: 'شيء على هذا الجهاز يحجب {server}: برنامج الحماية أو سياسة المتصفح أو إضافة أخرى.',
  errCut: 'الشبكة قطعت الاتصال بـ {server}. جرّب شبكة أخرى، مثل نقطة اتصال هاتفك.',
  errTimeout: 'لا يوجد رد من {server}. بعض الشبكات تحجب العنوان الذي تعطيه له خدمات DNS مثل 1.1.1.1. من إعدادات الأمان في المتصفح، اجعل «استخدام DNS الآمن» على ⁦Google (Public DNS)⁩ ثم حاول مرة أخرى.',
  openServer: 'افتح {server}',
  openDns: 'افتح إعداد الـ DNS',
  errGeneric: 'حدث خطأ. حاول مرة أخرى.',
  saveTitle: 'حفظ كلمة المرور هذه؟',
  saveFor: 'لـ {host}',
  saveNew: 'حفظ كعنصر جديد',
  update: 'تحديث',
  title: 'الاسم',
  label: 'الموقع / العميل',
  labelHint: 'يميّز العناصر التي لها نفس اسم المستخدم.',
  save: 'حفظ',
  notNow: 'ليس الآن',
  neverAsk: 'لا تسأل مرة أخرى',
  neverAskDone: 'لن يعرض درويش باس حفظ كلمات المرور على {site}.',
  saveOffOn: 'لا يُعرض حفظ كلمات المرور على هذا الموقع.',
  askAgain: 'اسأل مرة أخرى',
  saved: 'تم الحفظ في درويش باس',
  lockedSave: 'الخزنة مقفلة. افتحها لتحفظ كلمة المرور هذه.',
  unlockToSave: 'افتح الخزنة للحفظ',
  pendingNote: 'بعد فتح الخزنة يمكنك حفظ كلمة المرور التي كتبتها الآن لـ {who}.',
  pendingNoteSignIn: 'بعد تسجيل الدخول يمكنك حفظ كلمة المرور التي كتبتها الآن لـ {who}.',
  signedOutSave: 'لم تسجّل الدخول في درويش باس. سجّل الدخول لتحفظ كلمة المرور هذه.',
  signInToSave: 'سجّل الدخول للحفظ',
  notSignedIn: 'لم تسجّل الدخول',
  signInHint: 'اضغط أيقونة درويش باس في شريط المتصفح لتسجيل الدخول.',
  addHere: 'إضافة حساب لهذا الموقع',
  username: 'اسم المستخدم',
  password: 'كلمة المرور',
  cancel: 'إلغاء',
  sameNote: 'اسم المستخدم هذا له عناصر محفوظة هنا بالفعل. اختر العنصر الذي تريد تحديثه، أو احفظه كعنصر جديد — لن يُستبدل شيء إلا إذا اخترته.',
  pick: 'اختر عنصرًا',
  otpTitle: 'أدخل كود واتساب',
  otpBody: 'أرسلنا كودًا على واتساب إلى {phone}.',
  otpCode: 'الكود',
  otpTrust: 'لا تطلب الكود على هذا المتصفح لمدة 30 يومًا',
  otpVerify: 'تأكيد',
  otpResend: 'أرسل الكود مرة أخرى',
  otpResent: 'تم إرسال كود جديد.',
  back: 'رجوع',
  errOtpWrong: 'الكود غير صحيح. راجع آخر رسالة واتساب.',
  errOtpExpired: 'لم يعد هذا الكود صالحًا. سجّل الدخول مرة أخرى لتصلك رسالة جديدة.',
  errOtpWait: 'انتظر قليلًا قبل طلب كود جديد.',
  errOtpUnavailable: 'تعذّر إرسال كود واتساب الآن. حاول بعد دقائق.',
  errTooMany: 'محاولات كثيرة. انتظر بضع دقائق وحاول مرة أخرى.',
  errSubEnded: 'انتهى اشتراكك، فلا يمكن الحفظ. افتح الخزنة على الويب لتجديده.',
  errSignInAgain: 'سجّل الدخول مرة أخرى للمتابعة.',
  protectedEntry: 'عنصر محمي',
  protectedAsk: 'أدخل كلمة المرور الرئيسية لاستخدام هذا العنصر.',
  protectedHint: 'هذا العنصر محمي. اضغط أيقونة درويش باس في شريط المتصفح لملئه.',
  errMaster: 'كلمة المرور الرئيسية غير صحيحة.',
  confirm: 'متابعة',
  agreeTitle: 'قبل أن تبدأ',
  agreeLead: 'ليملأ درويش باس كلمات المرور ويحفظها، يستخدم هذه البيانات:',
  agreeForms: 'نماذج تسجيل الدخول في الصفحات التي تفتحها: عنوان الصفحة واسم المستخدم وكلمة المرور. لا يُحفظ أي حساب إلا إذا اخترت «حفظ».',
  agreeVault: 'ما تحفظه يُشفَّر على هذا الجهاز، ثم يُخزَّن على {server}. الخادم لا يستطيع قراءته.',
  agreeAccount: 'بريدك الإلكتروني ونوع جهازك وعنوان IP: لتسجيل دخولك وعرض أجهزتك وتنبيهك عند أي دخول جديد.',
  agreeNever: 'لا يحتفظ بسجل التصفح، ولا تُباع بياناتك ولا تُستخدم في الإعلانات.',
  agree: 'أوافق، متابعة',
  privacy: 'سياسة الخصوصية',
  noAccount: 'ليس لديك حساب؟',
  createAccount: 'أنشئ خزنتك',
};

export function tr(lang: Lang, key: keyof Dict, vars?: Record<string, string>): string {
  let s = (lang === 'ar' ? ar : en)[key];
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
  return s;
}

/** Tiny DOM builder: text always goes through textContent, never innerHTML. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, unknown> = {},
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k in el && k !== 'list' && k !== 'form') (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c != null && c !== false) el.append(c);
  return el;
}

const TAG_COLORS = [
  ['#f6d5cf', '#8e2a20'],
  ['#d3e4f5', '#1f4e80'],
  ['#d4ebdc', '#22603a'],
  ['#f7e7b8', '#7a5a0f'],
  ['#e3d9f2', '#533a84'],
  ['#cfe9e7', '#1d5f5a'],
];

/** Same colouring rule as the web app's key tags. */
export function keyTag(text?: string): HTMLElement | null {
  if (!text?.trim()) return null;
  let hash = 0;
  for (const ch of text.trim().toLowerCase()) hash = (hash * 31 + ch.codePointAt(0)!) >>> 0;
  const [bg, ink] = TAG_COLORS[hash % 6];
  const tag = h('span', { class: 'dp-tag' }, h('span', { class: 'dp-tag-hole' }), text.trim());
  tag.style.setProperty('--tag-bg', bg);
  tag.style.setProperty('--tag-ink', ink);
  return tag;
}

/**
 * "Save this password?", shown on the page after a login and in the popup. When this username
 * already has entries here, the user picks the one to update; a new entry is the default.
 * While the vault is locked it only offers to unlock: the login waits in the background.
 */
export function saveForm(
  lang: Lang,
  p: PendingSave,
  on: { save: (c: SaveChoice) => Promise<void>; later: () => void; never: () => void; unlock?: () => void },
): HTMLElement {
  const t = (k: keyof Dict) => tr(lang, k);
  const later = h('button', { class: 'btn', type: 'button' }, t('notNow'));
  later.addEventListener('click', () => on.later());
  const never = h('button', { class: 'btn never', type: 'button' }, t('neverAsk'));
  never.addEventListener('click', (e) => {
    if (e.isTrusted) on.never();
  });
  const head = [h('h2', {}, t('saveTitle')), h('div', { class: 'sub' }, `${p.username || '—'} @ ${p.host}`)];

  if (p.locked) {
    const unlock = h('button', { class: 'btn primary', type: 'button' }, t(p.signedOut ? 'signInToSave' : 'unlockToSave'));
    unlock.addEventListener('click', (e) => {
      if (e.isTrusted) on.unlock?.();
    });
    const note = h('div', { class: 'note' }, t(p.signedOut ? 'signedOutSave' : 'lockedSave'));
    return h('div', { class: 'save' }, ...head, note, h('div', { class: 'actions' }, never, later, unlock));
  }

  let choice = p.defaultUpdateId ?? 'new';
  const title = h('input', { value: p.suggestedTitle, dir: 'auto' });
  const label = h('input', { dir: 'auto', placeholder: t('labelHint') });
  const fields = h('div', { class: 'fields' }, h('label', {}, t('title'), title), h('label', {}, t('label'), label));
  const refresh = () => (fields.style.display = choice === 'new' ? '' : 'none');

  const options = h('div', {});
  const opt = (value: string, ...content: (Node | string | null)[]) => {
    const input = h('input', { type: 'radio', name: 'dp-choice', value, checked: value === choice });
    input.addEventListener('change', () => {
      choice = value;
      refresh();
    });
    return h('label', { class: 'opt' }, input, ...content);
  };
  if (p.same.length) {
    options.append(opt('new', h('span', { class: 't' }, t('saveNew'))));
    for (const s of p.same) options.append(opt(s.id, h('span', { class: 't' }, `${t('update')}: ${s.title}`), keyTag(s.label)));
  }

  const err = h('p', { class: 'err', role: 'alert' });
  const save = h('button', { class: 'btn primary', type: 'button' }, t('save'));
  save.addEventListener('click', async (e) => {
    if (!e.isTrusted) return;
    save.disabled = true;
    err.textContent = '';
    try {
      await on.save(choice === 'new' ? { mode: 'new', title: title.value, label: label.value } : { mode: 'update', id: choice });
    } catch (ex) {
      save.disabled = false;
      const code = ex instanceof Error ? ex.message : '';
      err.textContent = t(code === 'subscription_expired' ? 'errSubEnded' : code === 'signin_needed' ? 'errSignInAgain' : 'errGeneric');
    }
  });

  refresh();
  return h(
    'div',
    { class: 'save' },
    ...head,
    p.same.length ? h('div', { class: 'note' }, t('sameNote')) : null,
    options,
    fields,
    err,
    h('div', { class: 'actions' }, never, later, save),
  );
}
