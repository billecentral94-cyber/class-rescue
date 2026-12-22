import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { AppState } from '../shared/types.js';
import { SupabaseRepository } from '../server/supabaseRepository.js';

/**
 * Safe one-way migration from local data/state.json into Supabase PostgreSQL.
 * Checks if Supabase already contains rows before writing, preventing accidental overwrites.
 */
async function main() {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) {
    console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment.');
    process.exit(1);
  }

  const statePath = path.resolve(process.cwd(), 'data', 'state.json');
  if (!fs.existsSync(statePath)) {
    console.error(`Local state file not found at ${statePath}. Run the app first or use supabase/seed.sql.`);
    process.exit(1);
  }

  const localState = JSON.parse(fs.readFileSync(statePath, 'utf-8')) as AppState;
  const repo = new SupabaseRepository(url, key);
  const existing = await repo.load();

  if (existing.history.length > 0 && !process.argv.includes('--force')) {
    console.error(
      `Supabase already has ${existing.history.length} audit entries (version ${existing.version}). Pass --force to overwrite.`
    );
    process.exit(1);
  }

  await repo.save(localState);
  console.log(`Successfully migrated local state (version ${localState.version}) to Supabase.`);
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
