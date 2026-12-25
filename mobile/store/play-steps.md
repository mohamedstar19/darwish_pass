# رفع درويش باس على Google Play

نصوص كل الخانات وإجاباتها في [listing.md](listing.md)، والصور في هذا المجلد.

## 1. مفتاح الرفع (مرة واحدة، وأنت من ينشئه)

```powershell
powershell -ExecutionPolicy Bypass -File "G:\Darwish Pass Manager\mobile\scripts\make-play-key.ps1"
```

يطلب كلمة مرور جديدة مرتين، ولا تظهر وأنت تكتبها. تُحفظ في متغيّر ويندوز `DPASS_KEY_PASS` على جهازك فقط، والمفتاح في `mobile/keys/` (خارج git). بعدها انسخ مجلد `keys` إلى مكان آمن خارج الجهاز، واحفظ كلمة المرور في مدير كلمات المرور.

## 2. ملف الرفع

```powershell
powershell -ExecutionPolicy Bypass -File "G:\Darwish Pass Manager\mobile\scripts\build-play.ps1"
```

الناتج: `mobile/out/play/DarwishPass-play-<رقم النسخة>.aab`.

## 3. Play Console

1. **Create app**: الاسم، en-US، App، Free. الإقراران في آخر الصفحة (سياسات المطوّرين وقوانين التصدير) موافقة باسم صاحب الحساب.
2. **Set up your app**: الإجابات في listing.md.
3. **Store listing**: النصوص والصور بالإنجليزية، ثم ترجمة العربية (ar) بصورها.
4. **Closed testing** ← إصدار جديد ← ارفع ملف `.aab` ← قائمة المختبرين ← كل الدول ← Send for review. وافق على Play App Signing بالاختيار الافتراضي.

## 4. بعد موافقة جوجل

رابط انضمام المختبرين يظهر بعد الموافقة فقط: Closed testing ← Testers ← **Copy link**. جوجل لا ترسله لأحد، فأرسله أنت لمن في القائمة. من يفتحه يدخل بنفس بريد Google المسجّل في القائمة، ويضغط Become a tester، ثم يثبّت التطبيق. نص الرسالة جاهز في [testers-message.md](testers-message.md).

الحساب شخصي، لذلك تطلب جوجل اختبارًا مغلقًا قبل النشر للجميع: **12 مختبرًا على الأقل، منضمين 14 يومًا متصلة**. بعدها: Dashboard ← **Apply for production**.

## نسخة بلاي ونسخة الموقع

التطبيق واحد والكود واحد، والتوقيع مختلف: نسخة بلاي توقّعها جوجل، ونسخة الموقع بالمفتاح الذي كانت عليه دائمًا. لذلك لا تُثبَّت واحدة فوق الأخرى. من عنده نسخة الموقع يحذفها أولًا، ثم يثبّت من بلاي ويسجّل الدخول. الخزنة على الخادم فلا يضيع منها شيء.

## كل نسخة جديدة

ارفع `versionCode` و`versionName` في `mobile/android/app/build.gradle` (ومعهما `mobile/package.json`)، ثم شغّل `build-play.ps1` وارفع الملف في إصدار جديد. رقم `versionCode` يزيد في كل مرة.
