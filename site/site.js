// This page doesn't say where the vault is. If a customer is signed in to the vault in this browser, the
// server tells their account, and the "Open your vault" buttons appear.
document.addEventListener('DOMContentLoaded', async () => {
  const buttons = document.querySelectorAll('[data-vault][hidden]');
  if (!buttons.length) return;
  try {
    const { token } = JSON.parse(localStorage.getItem('dpm.account'));
    const res = await fetch('/api/account', { headers: { Authorization: `Bearer ${token}` } });
    const at = res.ok && (await res.json()).user.vaultPath;
    if (!at) return;
    // An old bookmark or installed app: go straight on.
    if (location.hash === '#open') return location.replace(at);
    for (const b of buttons) {
      b.href = at;
      b.hidden = false;
    }
  } catch {
    /* nobody is signed in here */
  }
});

// Language switch for the landing page (Arabic first). Both languages are already in the HTML.
(() => {
  const meta = {
    ar: { title: 'درويش باس — كل كلمات مرورك، كل واحدة في مكانها', dir: 'rtl' },
    en: { title: 'Darwish Pass — all your passwords, each in its own place', dir: 'ltr' },
  };
  const apply = (lang) => {
    const m = meta[lang] ? lang : 'ar';
    document.documentElement.lang = m;
    document.documentElement.dir = meta[m].dir;
    document.title = meta[m].title;
  };
  const fromUrl = new URLSearchParams(location.search).get('lang');
  let saved = null;
  try {
    saved = localStorage.getItem('dpm.site.lang');
  } catch {}
  apply(fromUrl || saved || 'ar');

  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('lang-toggle')?.addEventListener('click', () => {
      const next = document.documentElement.lang === 'ar' ? 'en' : 'ar';
      apply(next);
      try {
        localStorage.setItem('dpm.site.lang', next);
      } catch {}
    });
  });
})();
