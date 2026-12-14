import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.js';
import { buildApp } from './app.js';

// Secrets (OTP_API_KEY, …) live in a .env file next to package.json on the server, never in git.
const envFile = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const config = loadConfig();
const app = buildApp(config);

app.listen({ port: config.port, host: config.host }).then((address) => {
  app.log.info(`Darwish Pass listening on ${address} (registration: ${config.registration})`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    app.close().finally(() => process.exit(0));
  });
}
