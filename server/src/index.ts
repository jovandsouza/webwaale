import { createApp } from './app.js';
import { loadConfig, loadEnvFile } from './config.js';
import { closeDb, initDb } from './db.js';

async function main(): Promise<void> {
  loadEnvFile();
  const config = loadConfig();

  if (config.env === 'production') {
    if (!/^(libsql:|https?:|wss:)/.test(config.dbUrl)) {
      console.warn(
        '[config] WARNING: running in production with a local file database. On hosts with an ephemeral filesystem (e.g. Render free tier) the database is LOST on restart. Set TURSO_URL + TURSO_AUTH_TOKEN for a hosted Turso database.',
      );
    }
    if (config.uploadsProvider === 'disk') {
      console.warn(
        '[config] WARNING: running in production with disk-based upload storage. On hosts with an ephemeral filesystem (e.g. Render free tier) uploaded assets are LOST on restart. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_BUCKET to use Cloudflare R2.',
      );
    }
  }

  await initDb(config.dbUrl, config.tursoAuthToken);
  const app = createApp(config);

  const server = app.listen(config.port, () => {
    console.log(`WebWaale API listening on http://localhost:${config.port}`);
    console.log(`Environment: ${config.env}`);
    console.log(`Database: ${config.dbUrl}`);
  });

  function shutdown(): void {
    server.close(() => {
      void closeDb().then(() => process.exit(0));
    });
  }

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

void main();
