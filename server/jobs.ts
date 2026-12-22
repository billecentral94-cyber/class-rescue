import crypto from 'node:crypto';
import {
  AppState,
  ChaosCategory,
  ChaosScenario,
  RecoveryStrategy,
  SimulationJob,
  SimulationResult,
} from '../shared/types.js';
import { generateBatchScenarios, runScenarioSimulation } from './engine/chaos.js';
import { StateRepository } from './storage.js';

const cancelledJobs = new Set<string>();
const MAX_BATCH_SIZE = 60;

/**
 * Persistent background batch simulation job runner.
 * Processes one scenario per event-loop tick so HTTP requests remain responsive,
 * persists progress to the repository after every scenario, and survives browser refresh.
 */
export async function createAndStartBatchJob(
  repo: StateRepository,
  state: AppState,
  options: {
    name?: string;
    seed: number;
    count: number;
    minSeverity: number;
    maxSeverity: number;
    categories: ChaosCategory[];
    strategy: RecoveryStrategy;
    useBaseTimetable?: boolean;
  }
): Promise<{ job: SimulationJob; scenarios: ChaosScenario[] }> {
  const safeCount = Math.max(1, Math.min(options.count, MAX_BATCH_SIZE));
  const scenarios = generateBatchScenarios(
    options.seed,
    safeCount,
    options.minSeverity,
    options.maxSeverity,
    options.categories,
    state
  );

  const job: SimulationJob = {
    id: `job-${crypto.randomUUID().slice(0, 8)}`,
    name: options.name?.trim() || `Batch Seed ${options.seed} (${safeCount} scenarios)`,
    kind: 'batch',
    status: 'queued',
    seed: options.seed,
    baselineVersion: state.version,
    strategy: options.strategy,
    totalScenarios: scenarios.length,
    completedScenarios: 0,
    config: {
      seed: options.seed,
      count: safeCount,
      minSeverity: options.minSeverity,
      maxSeverity: options.maxSeverity,
      categories: options.categories,
      useBaseTimetable: options.useBaseTimetable ?? true,
    },
    createdAt: new Date().toISOString(),
  };

  const store = await repo.loadChaos();
  store.jobs.unshift(job);
  store.scenarios.unshift(...scenarios);
  await repo.saveChaos(store);

  // Run asynchronously on the event loop without blocking HTTP response
  setImmediate(() => {
    executeJob(repo, state, job.id, scenarios, options.strategy, options.useBaseTimetable ?? true).catch(
      (err) => {
        console.error(`Batch job ${job.id} failed:`, err);
      }
    );
  });

  return { job, scenarios };
}

async function executeJob(
  repo: StateRepository,
  stateSnapshot: AppState,
  jobId: string,
  scenarios: ChaosScenario[],
  strategy: RecoveryStrategy,
  useBaseTimetable: boolean
): Promise<void> {
  const storeStart = await repo.loadChaos();
  const jobRef = storeStart.jobs.find((j) => j.id === jobId);
  if (!jobRef) return;
  if (cancelledJobs.has(jobId) || jobRef.status === 'cancelled') {
    cancelledJobs.delete(jobId);
    jobRef.status = 'cancelled';
    jobRef.completedAt = new Date().toISOString();
    await repo.saveChaos(storeStart);
    return;
  }

  jobRef.status = 'running';
  jobRef.startedAt = new Date().toISOString();
  await repo.saveChaos(storeStart);

  const batchResults: SimulationResult[] = [];

  try {
    for (let i = 0; i < scenarios.length; i++) {
      // Yield to event loop between scenarios so other requests & cancels execute promptly
      await new Promise((resolve) => setTimeout(resolve, 15));

      const store = await repo.loadChaos();
      const activeJob = store.jobs.find((j) => j.id === jobId);
      if (!activeJob) return;

      if (cancelledJobs.has(jobId) || activeJob.status === 'cancelled') {
        cancelledJobs.delete(jobId);
        activeJob.status = 'cancelled';
        activeJob.completedAt = new Date().toISOString();
        await repo.saveChaos(store);
        return;
      }

      const result = runScenarioSimulation(
        scenarios[i],
        stateSnapshot,
        jobId,
        strategy,
        useBaseTimetable
      );
      batchResults.push(result);

      store.results.unshift(result);
      activeJob.completedScenarios = i + 1;

      if (i === scenarios.length - 1) {
        activeJob.status = 'completed';
        activeJob.completedAt = new Date().toISOString();
        const feasible = batchResults.filter(
          (r) => r.outcome === 'full_recovery' || r.outcome === 'no_impact'
        ).length;
        const avgCost =
          batchResults.length > 0
            ? Math.round(
                (batchResults.reduce((acc, r) => acc + r.recoveryCost, 0) / batchResults.length) * 10
              ) / 10
            : 0;
        activeJob.summary = {
          feasibleCount: feasible,
          feasibilityRatePct:
            batchResults.length > 0
              ? Math.round((feasible / batchResults.length) * 1000) / 10
              : 0,
          avgRecoveryCost: avgCost,
          partialCount: batchResults.filter((r) => r.outcome === 'partial_recovery').length,
          unrecoverableCount: batchResults.filter((r) => r.outcome === 'unrecoverable').length,
        };
      }

      await repo.saveChaos(store);
    }
  } catch (err) {
    const store = await repo.loadChaos();
    const activeJob = store.jobs.find((j) => j.id === jobId);
    if (activeJob) {
      activeJob.status = 'failed';
      activeJob.errorMessage = err instanceof Error ? err.message : 'Unexpected batch job error.';
      activeJob.completedAt = new Date().toISOString();
      await repo.saveChaos(store);
    }
  }
}

export async function cancelBatchJob(
  repo: StateRepository,
  jobId: string
): Promise<SimulationJob | null> {
  cancelledJobs.add(jobId);
  const store = await repo.loadChaos();
  const job = store.jobs.find((j) => j.id === jobId);
  if (!job) return null;
  if (job.status === 'queued' || job.status === 'running') {
    job.status = 'cancelled';
    job.completedAt = new Date().toISOString();
    await repo.saveChaos(store);
  }
  return job;
}

/**
 * On server startup, mark any previously 'running' or 'queued' jobs as failed (interrupted by restart)
 * so UI never shows permanently stuck jobs.
 */
export async function recoverStaleJobs(repo: StateRepository): Promise<void> {
  const store = await repo.loadChaos();
  let changed = false;
  for (const job of store.jobs) {
    if (job.status === 'queued' || job.status === 'running') {
      job.status = 'failed';
      job.errorMessage = 'Interrupted by server restart before completion.';
      job.completedAt = new Date().toISOString();
      changed = true;
    }
  }
  if (changed) {
    await repo.saveChaos(store);
  }
}
