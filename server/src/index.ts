import { createApp } from './app.js';
import { loadConfig, loadEnvFile } from './config.js';
import { closeDb, initDb } from './db.js';

async function main(): Promise<void> {
  loadEnvFile();
  const config = loadConfig();

  if (config.env === 'production') {
    // loadConfig() already refuses to boot when production storage is unsafe;
    // these lines are a final belt-and-braces log.
    if (!config.databaseUrl) {
      console.warn('[config] WARNING: DATABASE_URL not set — local SQLite in use (refused by the production guard in config.ts).');
    }
    if (config.uploadsProvider === 'disk') {
      console.warn('[config] WARNING: disk-based upload storage in use — set SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY in production.');
    }
  }

  await initDb(config.dbUrl);
  const app = createApp(config);

  // Bind explicitly to all interfaces so Render's routing can reach the app.
  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(`WebWaale API listening on 0.0.0.0:${config.port}`);
    console.log(`Environment: ${config.env}`);
    console.log(`Database: ${config.databaseUrl ? 'Supabase PostgreSQL (DATABASE_URL)' : 'local SQLite (dev)'}`);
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
