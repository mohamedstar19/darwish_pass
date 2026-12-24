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

// Opened from inside the Android app: the page alone, without links to the rest of the site.
if (new URLSearchParams(location.search).has('app')) {
  document.addEventListener('DOMContentLoaded', () => {
    for (const a of document.querySelectorAll('.brand, .foot a')) a.removeAttribute('href');
    for (const a of document.querySelectorAll('.doc a[href="/privacy"], .doc a[href="/delete-account"]')) a.href += '?app';
  });
}

// Language switch for the public pages (Arabic first). Both languages are already in the HTML.
(() => {
  const titles = document.querySelector('title').dataset;
  const apply = (lang) => {
    const m = lang === 'en' ? 'en' : 'ar';
    document.documentElement.lang = m;
    document.documentElement.dir = m === 'ar' ? 'rtl' : 'ltr';
    document.title = titles[m];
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
