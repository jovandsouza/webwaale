import { createApp } from './app.js';
import { loadConfig, loadEnvFile } from './config.js';
import { closeDb, initDb } from './db.js';

loadEnvFile();
const config = loadConfig();

initDb(config.dbPath);
const app = createApp(config);

const server = app.listen(config.port, () => {
  console.log(`WebWaale API listening on http://localhost:${config.port}`);
  console.log(`Environment: ${config.env}`);
  console.log(`Database: ${config.dbPath}`);
});

function shutdown(): void {
  server.close(() => {
    closeDb();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
