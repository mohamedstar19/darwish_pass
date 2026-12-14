// PM2 process file for the server box: pm2 start ecosystem.config.cjs && pm2 save
// Check the port is free first: ss -ltn | grep 3060 ; pm2 jlist
module.exports = {
  apps: [
    {
      name: 'darwish-pass',
      script: 'server/src/index.js',
      cwd: __dirname,
      // Node 22.5–22.12 needs the flag for node:sqlite; 22.13+ and 24 do not.
      // node_args: '--experimental-sqlite',
      env: {
        PORT: 3060,
        HOST: '127.0.0.1',
        TRUST_PROXY: 'true',
        // The address in WhatsApp sign-in alerts (their "not you?" link).
        PUBLIC_URL: 'https://pass.darwish-tech.com',
        // Switch to "closed" after creating your account(s), then: pm2 restart darwish-pass --update-env
        REGISTRATION: 'open',
        LOG_LEVEL: 'warn',
      },
    },
  ],
};
