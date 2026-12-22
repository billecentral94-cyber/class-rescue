import fs from 'node:fs';
import path from 'node:path';
import { createInitialState } from '../shared/sampleData.js';
import { AppState } from '../shared/types.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

/**
 * Storage repository abstraction.
 * Currently backed by a local persisted JSON file (data/state.json).
 * Replace this implementation with Supabase client calls when ready.
 */
export interface StateRepository {
  load(): AppState;
  save(state: AppState): void;
  reset(): AppState;
}

class JsonFileRepository implements StateRepository {
  private ensureDir(): void {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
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
    this.ensureDir();
    state.updatedAt = new Date().toISOString();
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf-8');
  }

  reset(): AppState {
    const initial = createInitialState();
    this.save(initial);
    return initial;
  }
}

export const stateRepository: StateRepository = new JsonFileRepository();
