// Real-browser check of the built extension: loads extension/dist into a Chromium browser, checks
// that its worker can reach the server and run WebAssembly (Argon2id), then signs in from the real
// toolbar popup with a made-up account. "invalid_credentials" is the expected, passing answer.
// The unit tests can't see browser rules like the extension's Content Security Policy; this can.
//   CHROMIUM=<path to chrome.exe> node extension/test/browser-check.mjs extension/dist <empty temp folder> [serverUrl]
// Branded Google Chrome (137+) ignores --load-extension: use Playwright's Chromium or Microsoft Edge.
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

import path from 'node:path';

// Chromium needs absolute paths here.
const [dist, profile] = process.argv.slice(2, 4).map((p) => path.resolve(p));
const server = process.argv[4] ?? 'https://pass.darwish-tech.com';
const exe = process.env.CHROMIUM;
if (!exe) throw new Error('set CHROMIUM to a Chromium or Edge executable');
const port = 9333;
const proc = spawn(exe, [
  `--user-data-dir=${profile}`,
  `--load-extension=${dist}`,
  `--disable-extensions-except=${dist}`,
  `--remote-debugging-port=${port}`,
  '--headless=new',
  '--no-sandbox',
  '--no-first-run',
  '--no-default-browser-check',
  'about:blank',
]);

async function targets() {
  return (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
}

function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const waiting = new Map();
  const logs = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && waiting.has(m.id)) {
      waiting.get(m.id)(m);
      waiting.delete(m.id);
    } else if (m.method === 'Runtime.consoleAPICalled') logs.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
    else if (m.method === 'Runtime.exceptionThrown') logs.push('EXC ' + m.params.exceptionDetails.text);
    else if (m.method === 'Log.entryAdded') logs.push(`LOG ${m.params.entry.level}: ${m.params.entry.text}`);
  };
  const open = new Promise((r) => (ws.onopen = r));
  return {
    logs,
    async send(method, params = {}) {
      await open;
      const my = ++id;
      ws.send(JSON.stringify({ id: my, method, params }));
      return new Promise((r) => waiting.set(my, r));
    },
    close: () => ws.close(),
  };
}

try {
  // Chromium has built-in extensions too: ours is the worker whose manifest says "Darwish Pass".
  let sw, worker;
  for (let i = 0; i < 40 && !sw; i++) {
    await sleep(500);
    for (const t of await targets().catch(() => [])) {
      if (t.type !== 'service_worker' || !t.url.startsWith('chrome-extension://')) continue;
      const w = cdp(t.webSocketDebuggerUrl);
      const r = await w.send('Runtime.evaluate', { returnByValue: true, expression: 'chrome.runtime.getManifest().name + " " + chrome.runtime.getManifest().version' });
      if (String(r.result?.result?.value).startsWith('Darwish Pass')) {
        console.log('loaded', r.result.result.value);
        sw = t;
        worker = w;
        break;
      }
      w.close();
    }
  }
  if (!sw) throw new Error('extension service worker not found');
  const extId = new URL(sw.url).host;
  console.log('extension id', extId);
  await worker.send('Runtime.enable');
  await worker.send('Log.enable');

  // The exact request api.ts makes, from the extension's own worker.
  const direct = await worker.send('Runtime.evaluate', {
    awaitPromise: true,
    returnByValue: true,
    expression: `fetch(${JSON.stringify(server)} + '/api/auth/prelogin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'nobody@example.test' }), cache: 'no-store' })
      .then(async (r) => 'HTTP ' + r.status + ' ' + (await r.text()).slice(0, 80), (e) => 'FETCH FAILED: ' + e)`,
  });
  console.log('worker fetch:', direct.result?.result?.value);
  const wasm = await worker.send('Runtime.evaluate', {
    awaitPromise: true,
    returnByValue: true,
    expression: `WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])).then(() => 'wasm OK', (e) => 'WASM FAILED: ' + e)`,
  });
  console.log('worker wasm:', wasm.result?.result?.value);
  const perms = await worker.send('Runtime.evaluate', { awaitPromise: true, returnByValue: true, expression: `chrome.permissions.getAll().then((p) => JSON.stringify(p.origins))` });
  console.log('host permissions:', perms.result?.result?.value);

  // Open the real toolbar popup (its messages come without a tab, like a person's click).
  const opened = await worker.send('Runtime.evaluate', { awaitPromise: true, returnByValue: true, expression: `chrome.action.openPopup().then(() => 'opened', (e) => 'openPopup failed: ' + e)` });
  console.log('popup:', opened.result?.result?.value);
  const popupUrl = `chrome-extension://${extId}/popup.html`;
  let target;
  for (let i = 0; i < 20 && !target; i++) {
    await sleep(300);
    target = (await targets()).find((t) => t.url.startsWith(popupUrl));
  }
  if (!target) throw new Error('popup target not found');
  const page = cdp(target.webSocketDebuggerUrl);
  await page.send('Runtime.enable');
  await sleep(1000);
  // First screen: what the extension does with the user's data. Nothing works before they agree.
  const early = await page.send('Runtime.evaluate', { awaitPromise: true, returnByValue: true, expression: `chrome.runtime.sendMessage({ type: 'login', serverUrl: ${JSON.stringify(server)}, email: 'nobody@example.test', password: 'x' })` });
  console.log('before agreeing:', JSON.stringify(early.result?.result?.value));
  await page.send('Runtime.evaluate', { returnByValue: true, expression: `document.querySelector('button.primary').click()` });
  await sleep(500);
  const t0 = Date.now();
  const r = await page.send('Runtime.evaluate', {
    awaitPromise: true,
    returnByValue: true,
    expression: `chrome.runtime.sendMessage({ type: 'login', serverUrl: ${JSON.stringify(server)}, email: 'nobody-${Date.now()}@example.test', password: 'Not-a-real-password-1' })`,
  });
  console.log('took', Date.now() - t0, 'ms');
  console.log('login answer:', JSON.stringify(r.result?.result?.value ?? r.result));
  const text = await page.send('Runtime.evaluate', { returnByValue: true, expression: `document.body.innerText` });
  console.log('popup shows:', JSON.stringify(text.result.result.value).slice(0, 200));
  await sleep(500);
  console.log('worker console:', JSON.stringify(worker.logs, null, 1));
  console.log('popup console:', JSON.stringify(page.logs, null, 1));
  worker.close();
  page.close();
} catch (e) {
  console.error('FAILED', e);
} finally {
  proc.kill();
}
