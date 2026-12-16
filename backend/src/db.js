import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool } = pg;

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

/**
 * Ensures the documents table and collection index exist on startup.
 */
export async function ensureSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS documents (
      collection TEXT NOT NULL,
      id TEXT NOT NULL,
      data JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (collection, id)
    );
    CREATE INDEX IF NOT EXISTS idx_documents_collection ON documents (collection);
  `);
}

/**
 * Applies database/seed.sql idempotently on startup if present.
 */
export async function runSeed() {
  const localSeedPath = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../database/seed.sql'
  );
  const candidates = [
    process.env.SEED_SQL_PATH,
    '/app/seed.sql',
    localSeedPath,
  ].filter(Boolean);

  for (const seedPath of candidates) {
    try {
      await fs.access(seedPath);
    } catch {
      continue;
    }

    const sql = (await fs.readFile(seedPath, 'utf8')).trim();
    if (sql) {
      await pool.query(sql);
      console.log(`Database seed applied from ${seedPath}`);
    }
    return;
  }

  console.log('No seed.sql found; skipping seed');
}
