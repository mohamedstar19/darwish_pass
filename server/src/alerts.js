// WhatsApp alerts about the account: a new sign-in, a master password reset or change.
// Every word in the message comes from this file: the device name a client sends is only matched
// against known systems and browsers, so nobody can slip a link or text of their own into it.
import { isIP } from 'node:net';

const SYSTEMS = [
  ['Android', /Android/i],
  ['iOS', /iPhone|iPad|iOS/i],
  ['Windows', /Windows/i],
  ['macOS', /Mac/i],
  ['Linux', /Linux/i],
];
// Edge and Chrome user agents also say "Safari", and Edge says "Chrome": order matters.
const BROWSERS = [
  ['Edge', /\bEdge?\b|Edg\//],
  ['Chrome', /Chrome/],
  ['Firefox', /Firefox/],
  ['Safari', /Safari/],
];

/** What kind of device signed in, from the client's device name or user agent. */
export function deviceParts(raw) {
  const s = String(raw ?? '');
  const system = SYSTEMS.find(([, re]) => re.test(s))?.[0] ?? null;
  return {
    system,
    phone: system === 'Android' || system === 'iOS',
    browser: BROWSERS.find(([, re]) => re.test(s))?.[0] ?? null,
    app: /^Darwish Pass\b/.test(s), // the Android app names itself "Darwish Pass · Android"
    extension: /\(extension\)/.test(s),
    installed: /\(app\)/.test(s), // the web vault installed as an app (PWA)
  };
}

export function describeDevice(raw, lang) {
  const d = deviceParts(raw);
  const ar = lang !== 'en';
  const kind = ar
    ? `${d.phone ? 'موبايل' : d.system ? 'كمبيوتر' : 'جهاز'}${d.system ? ` ${d.system}` : ''}`
    : `${d.system ? `${d.system} ` : ''}${d.phone ? 'phone' : d.system ? 'computer' : 'device'}`;
  const browser = d.browser ?? (ar ? 'المتصفح' : 'a browser');
  const via = d.app
    ? ar ? 'تطبيق درويش باس' : 'the Darwish Pass app'
    : d.extension
      ? ar ? `إضافة درويش باس في ${browser}` : `the Darwish Pass extension in ${browser}`
      : d.installed
        ? ar ? `الخزنة المثبّتة كتطبيق (${browser})` : `the installed web app (${browser})`
        : d.browser
          ? ar ? `متصفح ${d.browser}` : `${d.browser} browser`
          : ar ? 'متصفح' : 'a browser';
  return `${kind}${ar ? '، ' : ', '}${via}`;
}

/** "someone@example.com" → "so•••@example.com" */
export function maskEmail(email) {
  const [name, domain] = String(email).split('@');
  if (!domain) return '•••';
  return `${name.slice(0, Math.min(2, Math.max(1, name.length - 1)))}•••@${domain}`;
}

const COUNTRY = /^[A-Z]{2}$/;

/** Where the sign-in came from: IP address and, behind Cloudflare, the country. */
export function placeText(ip, country, lang) {
  const parts = [];
  if (isIP(ip)) parts.push(ip);
  let name = '';
  if (country === 'T1') name = lang === 'en' ? 'Tor network' : 'شبكة Tor';
  else if (COUNTRY.test(country ?? '') && country !== 'XX') {
    try {
      name = new Intl.DisplayNames([lang === 'en' ? 'en' : 'ar'], { type: 'region' }).of(country) ?? '';
    } catch {
      name = country;
    }
  }
  if (name) parts.push(`(${name})`);
  return parts.join(' ') || (lang === 'en' ? 'unknown' : 'غير معروف');
}

export function timeText(ms, lang, timeZone) {
  const opts = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' };
  try {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'ar-EG', { ...opts, timeZone }).format(ms);
  } catch {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'ar-EG', opts).format(ms);
  }
}

const TEXT = {
  ar: {
    login: {
      head: '*درويش باس: تسجيل دخول جديد*',
      what: (email) => `تم تسجيل الدخول إلى حسابك ${email}.`,
      notYou: 'إن لم تكن أنت، أخرِج هذا الجهاز الآن:',
      then: 'ثم غيّر كلمة المرور الرئيسية من الإعدادات، فمن دخل يعرفها.',
    },
    code: {
      head: '*درويش باس: تسجيل دخول بكود الاستعادة*',
      what: (email) => `تم تسجيل الدخول إلى حسابك ${email} بكلمة المرور الرئيسية وكود الاستعادة، بدون كود واتساب.`,
      notYou: 'إن لم تكن أنت، أخرِج هذا الجهاز الآن:',
      then: 'ثم غيّر كلمة المرور الرئيسية وأنشئ كود استعادة جديدًا من الإعدادات، فمن دخل يعرف الاثنين.',
    },
    recovery: {
      head: '*درويش باس: إعادة تعيين كلمة المرور الرئيسية*',
      what: (email) => `تم تعيين كلمة مرور رئيسية جديدة لحسابك ${email} برمز الاسترداد، وخرجت كل الأجهزة الأخرى.`,
      notYou: 'إن لم تكن أنت، فشخص ما معه رمز الاسترداد. أخرِج هذا الجهاز الآن:',
      then: 'ثم عيّن كلمة مرور جديدة برمز الاسترداد، وأنشئ رمز استرداد جديدًا من الإعدادات.',
    },
    password: {
      head: '*درويش باس: تغيير كلمة المرور الرئيسية*',
      what: (email) => `تم تغيير كلمة المرور الرئيسية لحسابك ${email}، وخرجت كل الأجهزة الأخرى.`,
      notYou: 'إن لم تكن أنت، أخرِج هذا الجهاز الآن:',
      then: 'ثم عيّن كلمة مرور جديدة برمز الاسترداد.',
    },
    device: 'الجهاز',
    time: 'الوقت',
    place: 'المكان',
    you: 'إن كنت أنت، فلا تفعل شيئًا.',
  },
  en: {
    login: {
      head: '*Darwish Pass: new sign-in*',
      what: (email) => `Someone signed in to your account ${email}.`,
      notYou: 'If this wasn’t you, sign this device out now:',
      then: 'Then change your master password in Settings: whoever signed in knows it.',
    },
    code: {
      head: '*Darwish Pass: sign-in with the recovery code*',
      what: (email) => `Someone signed in to your account ${email} with the master password and the recovery code, without a WhatsApp code.`,
      notYou: 'If this wasn’t you, sign this device out now:',
      then: 'Then change your master password and make a new recovery code in Settings: whoever signed in knows both.',
    },
    recovery: {
      head: '*Darwish Pass: master password reset*',
      what: (email) => `A new master password was set for ${email} with the recovery code, and every other device was signed out.`,
      notYou: 'If this wasn’t you, someone has your recovery code. Sign this device out now:',
      then: 'Then set a new master password with the recovery code, and make a new recovery code in Settings.',
    },
    password: {
      head: '*Darwish Pass: master password changed*',
      what: (email) => `The master password of ${email} was changed, and every other device was signed out.`,
      notYou: 'If this wasn’t you, sign this device out now:',
      then: 'Then set a new master password with your recovery code.',
    },
    device: 'Device',
    time: 'Time',
    place: 'From',
    you: 'If this was you, there’s nothing to do.',
  },
};

/** The WhatsApp message. kind: login | code | recovery | password. */
export function alertMessage({ kind, lang, email, device, at, ip, country, link, timeZone }) {
  const T = TEXT[lang === 'en' ? 'en' : 'ar'];
  const k = T[kind] ?? T.login;
  return [
    k.head,
    k.what(maskEmail(email)),
    '',
    `${T.device}: ${describeDevice(device, lang)}`,
    `${T.time}: ${timeText(at, lang, timeZone)}`,
    `${T.place}: ${placeText(ip, country, lang)}`,
    '',
    T.you,
    ...(link ? [k.notYou, link, k.then] : [k.then]),
  ].join('\n');
}

const FAMILY_TEXT = {
  ar: {
    asked: '*درويش باس: طلب فتح خزنتك*',
    askedWhat: (who) => `شخص يحمل كارت العائلة الخاص بحسابك ${who} طلب فتح خزنتك.`,
    opensAt: (when) => `إن لم ترفض، ستُفتح له يوم ${when}، ويرى كل ما فيها.`,
    refuse: 'أنت بخير؟ ارفض الطلب من هنا:',
    daily: 'ستصلك هذه الرسالة كل يوم حتى ذلك الموعد.',
    opened: '*درويش باس: فُتحت خزنتك*',
    openedWhat: (who) => `انتهت مدة الانتظار، وفتح شخص يحمل كارت العائلة خزنة حسابك ${who}، ورأى كل ما فيها.`,
    close: 'أنت بخير؟ أغلقها من هنا:',
    after: 'ثم غيّر كلمات المرور المهمة، فقد رآها أو حفظ نسخة منها.',
    noLink: 'للرفض، افتح خزنتك واضغط «رفض الطلب».',
  },
  en: {
    asked: '*Darwish Pass: request to open your vault*',
    askedWhat: (who) => `Someone holding a family card of your account ${who} asked to open your vault.`,
    opensAt: (when) => `If you don’t refuse, it opens for them on ${when}, with everything in it.`,
    refuse: 'Are you OK? Refuse the request here:',
    daily: 'You’ll get this message every day until then.',
    opened: '*Darwish Pass: your vault was opened*',
    openedWhat: (who) => `The waiting time ended, and someone holding a family card opened the vault of your account ${who} and saw everything in it.`,
    close: 'Are you OK? Close it here:',
    after: 'Then change your important passwords: they were seen, and may have been saved.',
    noLink: 'To refuse, open your vault and press “Refuse the request”.',
  },
};

/** To the owner: a trusted person asked for the vault (sent every day of the wait), or opened it. */
export function familyMessage({ lang, email, opened, opensAt, link, timeZone }) {
  const T = FAMILY_TEXT[lang === 'en' ? 'en' : 'ar'];
  const who = maskEmail(email);
  return opened
    ? [T.opened, T.openedWhat(who), '', ...(link ? [T.close, link] : [T.noLink]), T.after].join('\n')
    : [T.asked, T.askedWhat(who), T.opensAt(timeText(opensAt, lang, timeZone)), '', ...(link ? [T.refuse, link] : [T.noLink]), '', T.daily].join('\n');
}

/** The message sent by "Send a test message" in Settings. */
export function testMessage({ lang, email }) {
  const who = maskEmail(email);
  return lang === 'en'
    ? [
        '*Darwish Pass: test message*',
        'You asked for this message in Settings, so sign-in alerts reach this number.',
        '',
        `A message like it comes at every new sign-in to your account ${who}: which device, when and from where, with a link that signs that device out if it wasn’t you.`,
      ].join('\n')
    : [
        '*درويش باس: رسالة تجربة*',
        'طلبت هذه الرسالة من الإعدادات، وتنبيهات الدخول تصل إلى هذا الرقم.',
        '',
        `ستصلك رسالة مثلها عند كل تسجيل دخول جديد إلى حسابك ${who}: أي جهاز، ومتى، ومن أين، ومعها رابط يُخرج هذا الجهاز إن لم تكن أنت.`,
      ].join('\n');
}
