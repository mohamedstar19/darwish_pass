# نشر الإضافة على متجر Chrome

كل ما يطلبه المتجر جاهز في هذا الملف. النصوص الإنجليزية داخل المربعات تُنسخ كما هي.

| المطلوب | الملف |
| --- | --- |
| ملف الرفع | `extension/out/darwish-pass-chrome-web-store-<رقم النسخة>.zip` |
| صور الصفحة الإنجليزية | `extension/store/en/` (5 صور) |
| صور الصفحة العربية | `extension/store/ar/` (5 صور) |
| البانر الصغير | `extension/store/promo-small-440x280.png` |
| البانر الكبير | `extension/store/promo-marquee-1400x560.png` |
| سياسة الخصوصية | `https://pass.darwish-tech.com/privacy?lang=en` |

## 1. حساب المطوّر

1. افتح <https://chrome.google.com/webstore/devconsole> بحساب جوجل الذي ستنشر به. **البريد لا يتغيّر بعد التسجيل**، والأفضل بريد خاص بالشركة.
2. فعّل التحقق بخطوتين على هذا الحساب. لا يمكن النشر بدونه.
3. وافق على الشروط وادفع رسوم التسجيل: 5 دولارات مرة واحدة.
4. من **Account** اكتب اسم الناشر (`Darwish Tech`) وبريد التواصل، ثم افتح رابط التأكيد الذي يصل إلى هذا البريد. بريد التواصل يظهر للناس.
5. درويش باس له اشتراك مدفوع، لذلك تطلب جوجل عنوانًا فعليًا للناشر.
6. **Trader أو Non-trader** (قانون الاتحاد الأوروبي): القرار لك، وهو إقرار قانوني. من يبيع اشتراكًا ضمن نشاطه التجاري أقرب إلى Trader. مع Trader يظهر الاسم القانوني والعنوان ورقم الهاتف في صفحة الإضافة.

## 2. حساب للمراجع

المراجع يحتاج حسابًا يجرّب به، وإلا قد تُرفض الإضافة لأنه لا يستطيع فتحها.

1. أنشئ حسابًا جديدًا من <https://pass.darwish-tech.com/join/> ببريد مخصص للمراجعة وكلمة مرور لا تستخدمها في أي مكان آخر.
2. لا تضف رقم واتساب إلى هذا الحساب. المراجع لن يصله الكود.
3. وافق على طلب التفعيل الخاص به في licensor. التجربة 14 يومًا، والمراجعة قد تأخذ أسابيع.
4. لا تحفظ فيه أي كلمة مرور حقيقية.

## 3. الرفع

**Add new item** ← اختر ملف الرفع ← **Upload**.

## 4. تبويب Store listing

- **Category:** Privacy & Security
- **Language:** English
- **Homepage URL:** `https://pass.darwish-tech.com/`
- **Support URL:** `https://www.darwish-tech.com/` (فيه البريد وواتساب)
- **Store icon:** `extension/src/icons/128.png`

الاسم والوصف القصير يأتيان من ملف الإضافة بالعربي والإنجليزي.

**Detailed description (English):**

```text
Darwish Pass fills in your passwords, saves new ones and creates strong ones, from a vault that only you can open.

Many accounts, one username
Three routers that all use "admin"? Two accounts on the same site? Each one is kept separately, with a tag such as Home, Clinic or Work. When several match a page, you see them all and pick the right one. Nothing is replaced unless you choose the entry to update.

What it does
• Lists the logins saved for the page you are on, and fills in the one you pick
• Offers to save a login after you sign in, with "Don't ask again" for any site
• Works on websites and on devices at local addresses, such as routers and cameras
• Creates strong passwords
• Searches your vault and copies a username or password
• Asks for your master password again before using an entry you marked as protected
• Locks by itself after 30 minutes without use

Your data
• Your vault is encrypted on your computer before it is sent. Our server stores it and can't read it.
• Your master password never leaves your computer.
• You can turn on a WhatsApp code for new sign-ins, and get a message when a new device signs in.
• The extension reads no login until you agree to it. It keeps no browsing history and shows no ads.

What you need
A Darwish Pass account. You can create one from the extension. The first 14 days are free, then saving new passwords needs a subscription, which is sold by Darwish Tech and not by Google.

In English and Arabic.
```

ثم اختر **Arabic** من قائمة اللغة أعلى التبويب، وارفع صور `ar/`.

**Detailed description (Arabic):**

```text
درويش باس يملأ كلمات مرورك، ويحفظ الجديد منها، وينشئ كلمات قوية، من خزنة لا يفتحها غيرك.

حسابات كثيرة باسم مستخدم واحد
ثلاثة راوترات كلها باسم admin؟ حسابان على الموقع نفسه؟ كل حساب محفوظ وحده بعلامة مثل البيت أو العيادة أو الشغل. وعندما يطابق الصفحة أكثر من حساب، تظهر لك كلها وتختار الصحيح. لا يُستبدل شيء إلا إذا اخترت العنصر الذي تريد تحديثه.

ماذا تفعل الإضافة
• تعرض الحسابات المحفوظة للصفحة التي أمامك، وتملأ ما تختاره
• تعرض عليك حفظ الحساب بعد تسجيل الدخول، مع خيار «لا تسأل مرة أخرى» لأي موقع
• تعمل على المواقع وعلى الأجهزة ذات العناوين المحلية مثل الراوترات والكاميرات
• تنشئ كلمات مرور قوية
• تبحث في خزنتك وتنسخ اسم المستخدم أو كلمة المرور
• تطلب كلمة المرور الرئيسية مرة أخرى قبل استخدام أي عنصر جعلته محميًا
• تُقفل وحدها بعد 30 دقيقة بلا استخدام

بياناتك
• خزنتك تُشفَّر على جهازك قبل إرسالها. خادمنا يخزّنها ولا يستطيع قراءتها.
• كلمة المرور الرئيسية لا تخرج من جهازك أبدًا.
• يمكنك تفعيل كود واتساب لتسجيل الدخول، وتصلك رسالة عندما يدخل جهاز جديد.
• لا تقرأ الإضافة أي بيانات دخول قبل موافقتك، ولا تحتفظ بسجل التصفح، ولا تعرض إعلانات.

ما تحتاجه
حساب درويش باس، ويمكنك إنشاؤه من الإضافة. أول 14 يومًا مجانية، وبعدها يحتاج حفظ كلمات مرور جديدة إلى اشتراك تبيعه Darwish Tech وليس جوجل.

بالعربية والإنجليزية.
```

## 5. تبويب Privacy

**Single purpose:**

```text
A password manager: it fills in, saves and creates passwords from the user's encrypted Darwish Pass vault.
```

**storage justification:**

```text
Keeps the user's settings (language, sites where they chose "Don't ask again"), the sign-in token and the encrypted vault key. While the vault is open, its key is kept in chrome.storage.session, which stays in memory and is cleared when the browser closes.
```

**alarms justification:**

```text
Checks once a minute whether the vault has been unused for 30 minutes, and locks it.
```

**Host permission justification:**

```text
A password manager has to work on any site where the user has an account, including routers and cameras at local addresses, so the list of sites can't be known in advance. On each page the extension looks for a login form, shows the entries saved for that page's address, fills in the one the user picks, and offers to save a new login after the user signs in. It reads no typed login until the user agrees on the extension's first screen. The extension only sends data to https://pass.darwish-tech.com, and vault entries are encrypted before they are sent.
```

**Are you using remote code?** No, I am not using remote code.

**Data usage.** علّم على هذه الثلاثة فقط:

- [x] **Personally identifiable information**: البريد الإلكتروني.
- [x] **Authentication information**: كلمات المرور.
- [x] **Location**: لأن تعريف جوجل له يشمل عنوان IP، والخادم يسجّله عند الدخول.

ثم الإقرارات الثلاثة أسفلها. الكود يطابقها: لا بيع للبيانات، ولا استخدام خارج غرض الإضافة، ولا استخدام للائتمان. اقرأها قبل أن تعلّم عليها، فهي إقرار باسمك.

**Privacy policy URL:** `https://pass.darwish-tech.com/privacy?lang=en`

## 6. تبويب Distribution

- **Visibility:** Public. اختر **Unlisted** إذا أردتها لمن معه الرابط فقط.
- **Regions:** All regions، أو الدول التي تبيع فيها فقط.
- أعلن أن هناك مشتريات أو اشتراكات إذا ظهر السؤال.

## 7. تبويب Test instructions

ضع بريد حساب المراجع وكلمة مروره في الخانات المخصصة لهما، ولا تكتبهما في هذا الملف: المستودع عام.

```text
1. Click the Darwish Pass icon in the toolbar and choose "Agree and continue".
2. Sign in with the test account's email and master password. No WhatsApp code is asked for on this account.
3. Open any website's login page, type a made-up username and password, and press the site's login button. A "Save this password?" box appears at the top of the page. Choose Save.
4. Open the same login page again and click the username field. Click the small gold key that appears in it and pick the entry: the form is filled in.
5. Click the toolbar icon to see the entries for this site, search the vault and generate a password.

The WebAssembly in background.js is the Argon2id key derivation function from the open-source hash-wasm library. It is part of the package; nothing is downloaded. It turns the master password into the key that opens the vault.
```

## 8. الإرسال

**Submit for review**. أغلب المراجعات تنتهي خلال أيام، وبعضها يأخذ أسابيع لأن الحساب جديد والإضافة تعمل على كل المواقع. إذا مرّت ثلاثة أسابيع بلا رد، راسل دعم المتجر.

## كل نسخة جديدة بعد النشر

1. ارفع رقم النسخة في `extension/src/manifest.json` و`extension/package.json`، ثم `npm run build -w extension`.
2. في لوحة المطوّر: **Package** ← **Upload new package** ← الملف الجديد من `extension/out/` ← **Submit for review**.

نسخة المتجر هي نسخة الموقع نفسها بدون صلاحية `webRequest`. هذه الصلاحية تشرح سبب فشل الاتصال فقط، ووجودها يبطئ المراجعة.
