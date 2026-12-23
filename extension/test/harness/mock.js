// Stand-in for the background worker so the real content script can run in a plain page.
(() => {
  const q = new URLSearchParams(location.search);
  let lang = q.get('lang') || 'en';
  let state = q.get('state') || 'unlocked';
  const entries = [
    { id: 'clinic', title: 'Router', label: 'Clinic', username: 'admin', type: 'device', place: location.host, exact: true, password: 'Clinic#1' },
    { id: 'home', title: 'Router', label: 'Home', username: 'admin', type: 'device', place: location.host, exact: true, password: 'Home#2' },
    { id: 'pharm', title: 'Router', label: 'Pharmacy', username: 'admin', type: 'device', place: location.host, exact: true, password: 'Pharma#3' },
  ];
  let pending = q.get('pending') ? { username: 'admin', password: 'New#9', url: location.href } : null;
  const listeners = [];
  const log = (window.__log = []);
  const show = () => {
    const el = document.getElementById('log');
    if (el) el.textContent = log.map((m) => JSON.stringify(m)).join('\n');
  };
  const strip = ({ password, ...rest }) => rest;
  const answer = (msg) => {
    switch (msg.type) {
      case 'status': return { agreed: state !== 'new', configured: state !== 'new' && state !== 'signin', unlocked: state === 'unlocked', serverUrl: state === 'signin' ? '' : 'https://pass.example.test', vaultUrl: 'https://pass.example.test/app/', email: 'me@example.test', lang };
      case 'setLang': lang = msg.lang; return true;
      case 'login': case 'unlock': state = 'unlocked'; return true;
      case 'lock': state = 'locked'; return true;
      case 'logout': state = 'signin'; return true;
      case 'sync': case 'fillTab': return true;
      case 'search': return entries.filter((e) => (e.title + ' ' + e.label).toLowerCase().includes(msg.q.toLowerCase())).map(strip);
      case 'secret': { const e = entries.find((x) => x.id === msg.id); return e && { username: e.username, password: e.password }; }
      case 'generate': return 'Vq7#mR2!pLx9@wZt4$Kc';
      case 'matches': return entries.map(strip);
      case 'fill': { const e = entries.find((x) => x.id === msg.id); return e && { username: e.username, password: e.password }; }
      case 'capture': {
        if (state === 'unlocked' && entries.some((e) => e.username === msg.username && e.password === msg.password)) return null;
        pending = msg;
        return true;
      }
      case 'pendingSave': {
        if (!pending) return null;
        if (state !== 'unlocked') return { host: location.host, username: pending.username, suggestedTitle: location.hostname, same: [], defaultUpdateId: null, locked: true, signedOut: state === 'signin' || undefined };
        const same = entries.filter((e) => e.username === pending.username).map(strip);
        return { host: location.host, username: pending.username, suggestedTitle: location.hostname, same,
          defaultUpdateId: same.some((s) => s.id === pending.filledId) ? pending.filledId : null };
      }
      case 'commitSave': pending = null; return true;
      case 'addEntry': return true;
      case 'dismissSave': pending = null; return true;
      case 'openPopup':
        // Stands in for unlocking in the popup: the background then tells the page.
        state = 'unlocked';
        setTimeout(() => listeners.forEach((fn) => fn({ type: 'checkPending' })), 400);
        return true;
    }
    return null;
  };
  window.chrome = {
    runtime: {
      sendMessage: async (msg) => {
        log.push(msg.type === 'capture' ? { ...msg, password: '•'.repeat(msg.password.length) } : msg);
        show();
        return { ok: true, result: answer(msg) };
      },
      onMessage: { addListener: (fn) => listeners.push(fn) },
      getManifest: () => ({ version: '0.1.2' }),
    },
    tabs: {
      query: async () => [{ id: 1, url: 'http://192.168.1.1/' }],
      sendMessage: async (_id, msg) => (msg.type === 'readForm' && q.get('typed') ? { username: 'admin', password: 'Typed#1' } : null),
    },
  };
})();
