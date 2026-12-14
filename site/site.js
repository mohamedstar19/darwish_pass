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
