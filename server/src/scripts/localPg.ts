import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import fs from 'node:fs';
import EmbeddedPostgres from 'embedded-postgres';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const port = Number(process.env.LOCAL_PG_PORT || 5433);
const user = process.env.LOCAL_PG_USER || 'twiggy';
const password = process.env.LOCAL_PG_PASSWORD || 'twiggy_dev_password';
const database = process.env.LOCAL_PG_DATABASE || 'twiggy';
const databaseDir = path.resolve(__dirname, '../../../.pgdata');

function isPortOpen(p: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port: p, host: '127.0.0.1' });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

async function main() {
  if (await isPortOpen(port)) {
    console.log(`[localPg] Port ${port} is already accepting connections. Assuming Postgres is running.`);
    return;
  }

  const pg = new EmbeddedPostgres({
    databaseDir,
    user,
    password,
    port,
    persistent: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
  });

  const isInitialized = fs.existsSync(path.join(databaseDir, 'PG_VERSION'));
  if (!isInitialized) {
    console.log(`[localPg] Initializing embedded PostgreSQL data dir at ${databaseDir}...`);
    await pg.initialise();
  }

  console.log(`[localPg] Starting PostgreSQL on 127.0.0.1:${port}...`);
  await pg.start();

  try {
    await pg.createDatabase(database);
    console.log(`[localPg] Created database "${database}".`);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.toLowerCase().includes('already exists')) {
      console.log(`[localPg] Database "${database}" check: ${msg}`);
    }
  }

  console.log(
    `[localPg] PostgreSQL READY: postgresql://${user}:${password}@localhost:${port}/${database}?schema=public`,
  );

  const shutdown = async () => {
    console.log('[localPg] Stopping PostgreSQL...');
    try {
      await pg.stop();
    } catch {
      // ignore shutdown error
    }
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  // Keep process alive
  await new Promise(() => {});
}

main().catch((err) => {
  console.error('[localPg] Failed:', err);
  process.exit(1);
});
