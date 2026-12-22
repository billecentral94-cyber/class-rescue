import fs from 'node:fs';
import path from 'node:path';
import { createInitialState } from '../shared/sampleData.js';
import { AppState, ChaosStore } from '../shared/types.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const CHAOS_FILE = path.join(DATA_DIR, 'chaos.json');

export function createEmptyChaosStore(): ChaosStore {
  return {
    scenarios: [],
    jobs: [],
    results: [],
    adversarialReports: [],
    optimizerRuns: [],
  };
}

/**
 * Storage repository abstraction.
 * Supports both JsonFileRepository (local dev / fallback) and SupabaseRepository (PostgreSQL cloud).
 */
export interface StateRepository {
  readonly mode: 'local-json' | 'supabase';
  load(): AppState | Promise<AppState>;
  save(state: AppState): void | Promise<void>;
  reset(): AppState | Promise<AppState>;
  loadChaos(): ChaosStore | Promise<ChaosStore>;
  saveChaos(store: ChaosStore): void | Promise<void>;
}

export class JsonFileRepository implements StateRepository {
  readonly mode = 'local-json' as const;

  private ensureDir(): void {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  }

  private atomicWrite(target: string, data: unknown): void {
    this.ensureDir();
    const tmp = `${target}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmp, target);
  }

  load(): AppState {
    this.ensureDir();
    if (!fs.existsSync(STATE_FILE)) {
      const initial = createInitialState();
      this.save(initial);
      return initial;
    }
    try {
      const raw = fs.readFileSync(STATE_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as AppState;
      if (!parsed || !Array.isArray(parsed.currentTimetable)) {
        const initial = createInitialState();
        this.save(initial);
        return initial;
      }
      return parsed;
    } catch {
      const initial = createInitialState();
      this.save(initial);
      return initial;
    }
  }

  save(state: AppState): void {
    state.updatedAt = new Date().toISOString();
    this.atomicWrite(STATE_FILE, state);
  }

  reset(): AppState {
    const initial = createInitialState();
    this.save(initial);
    return initial;
  }

  loadChaos(): ChaosStore {
    this.ensureDir();
    if (!fs.existsSync(CHAOS_FILE)) {
      const empty = createEmptyChaosStore();
      this.saveChaos(empty);
      return empty;
    }
    try {
      const raw = fs.readFileSync(CHAOS_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<ChaosStore>;
      return {
        scenarios: Array.isArray(parsed.scenarios) ? parsed.scenarios : [],
        jobs: Array.isArray(parsed.jobs) ? parsed.jobs : [],
        results: Array.isArray(parsed.results) ? parsed.results : [],
        adversarialReports: Array.isArray(parsed.adversarialReports) ? parsed.adversarialReports : [],
        optimizerRuns: Array.isArray(parsed.optimizerRuns) ? parsed.optimizerRuns : [],
      };
    } catch {
      const empty = createEmptyChaosStore();
      this.saveChaos(empty);
      return empty;
    }
  }

  saveChaos(store: ChaosStore): void {
    // Keep bounded storage on local disk
    const bounded: ChaosStore = {
      scenarios: store.scenarios.slice(0, 300),
      jobs: store.jobs.slice(0, 100),
      results: store.results.slice(0, 1000),
      adversarialReports: store.adversarialReports.slice(0, 25),
      optimizerRuns: store.optimizerRuns.slice(0, 25),
    };
    this.atomicWrite(CHAOS_FILE, bounded);
  }
}

export async function createStateRepository(): Promise<StateRepository> {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (url && key) {
    const { SupabaseRepository } = await import('./supabaseRepository.js');
    return new SupabaseRepository(url, key);
  }
  return new JsonFileRepository();
}

export const stateRepository: StateRepository = new JsonFileRepository();
