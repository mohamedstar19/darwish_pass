// Runs the app against the fake WhatsApp gateway and licensor, to try the sign-in code and
// subscription screens by hand. Data lives in memory only.
//   node server/test/demo-server.js [port]
// Control port (port + 1), for flipping the fake licence server:
//   /code  last WhatsApp code     /expire  trial ends     /renew  trial back
//   /down  licensor outage        /up      licensor back
//   /approve  approve the newest activation request (1 year)    /reject  reject it
import { createServer } from 'node:http';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { fakeGateway, fakeLicensor } from './fakes.js';

const port = Number(process.argv[2] ?? 3062);
const gw = await fakeGateway({ log: true });
const lic = await fakeLicensor({ log: true, keys: { 'DEMO-1234-5678': { expiresAt: Date.now() + 365 * 86_400_000 } } });
const app = buildApp(
  loadConfig({
    dbFile: ':memory:',
    secret: 'demo-only',
    logger: false,
    otpUrl: gw.url,
    otpApiKey: gw.apiKey,
    licensorUrl: lic.url,
    licensorProduct: lic.productId,
    subscribeUrl: 'https://darwish-tech.com/',
  }),
);
await app.listen({ port, host: '127.0.0.1' });

const actions = {
  '/code': () => gw.state.lastCode ?? '',
  '/message': () => gw.state.messages.at(-1)?.text ?? '',
  '/messages-off': () => ((gw.state.messagesAllowed = false), 'general messages refused'),
  '/messages-on': () => ((gw.state.messagesAllowed = true), 'general messages allowed'),
  '/expire': () => ((lic.state.trialExpired = true), 'trial ended'),
  '/renew': () => ((lic.state.trialExpired = false), 'trial back'),
  '/down': () => ((lic.state.down = true), 'licensor down'),
  '/up': () => ((lic.state.down = false), 'licensor up'),
  '/approve': () => lic.approve() ?? 'no pending request',
  '/reject': () => (lic.reject() ? 'rejected' : 'no pending request'),
  '/requests': () => JSON.stringify(lic.state.requests),
};
createServer((req, res) => res.end(String(actions[req.url]?.() ?? 'unknown'))).listen(port + 1, '127.0.0.1');
console.log(`Demo: http://localhost:${port}/app/  (control: http://127.0.0.1:${port + 1}/code)`);
console.log('Licence key that works: DEMO-1234-5678');
