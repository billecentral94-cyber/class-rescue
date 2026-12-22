import {
  AdversarialReport,
  AnalysisResponse,
  AppState,
  ChaosCategory,
  ChaosScenario,
  ChaosStore,
  Disruption,
  ImpactRadarReport,
  ObjectiveWeights,
  OptimizerReport,
  RecoveryStrategy,
  ResilienceAnalytics,
  SimulationJob,
  SimulationResult,
  TimeSlot,
  ValidationResult,
} from '../shared/types';

export interface HealthPayload {
  ok: boolean;
  product: string;
  storage: string;
  authRequired: boolean;
  supabaseConfigured: boolean;
  aiProviders: { gemini: boolean; groq: boolean; deterministicFallback: boolean };
  limits: {
    maxBatchScenarios: number;
    maxAdversarialEvaluations: number;
    rateLimitPerMinute: number;
  };
}

export interface StatePayload {
  state: AppState;
  validation: ValidationResult;
}

async function reqJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const fetchHealth = () => reqJson<HealthPayload>('/api/health');
export const fetchState = () => reqJson<StatePayload>('/api/state');

export const analyzeDisruption = (message: string, strategy: RecoveryStrategy = 'balanced') =>
  reqJson<AnalysisResponse>('/api/disrupt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, strategy }),
  });

export const applyDisruption = (
  rawText: string,
  disruption: Disruption,
  expectedVersion: number,
  strategy: RecoveryStrategy = 'balanced',
  acknowledgeIncomplete = false
) =>
  reqJson<{ state: AppState; applied: AnalysisResponse; validation: ValidationResult }>(
    '/api/apply',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rawText,
        disruption,
        expectedVersion,
        strategy,
        acknowledgeIncomplete,
      }),
    }
  );

export const rollbackVersion = (targetVersion: number) =>
  reqJson<StatePayload>('/api/rollback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ targetVersion }),
  });

export const resetState = () => reqJson<StatePayload>('/api/reset', { method: 'POST' });

export const fetchChaosState = () => reqJson<ChaosStore>('/api/chaos/state');

export const parseNLScenario = (message: string) =>
  reqJson<{ scenario: ChaosScenario | null; source: string; clarification?: string }>(
    '/api/chaos/parse-nl',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message }),
    }
  );

export const runChaosSimulation = (payload: {
  mode: 'manual' | 'random';
  name?: string;
  strategy?: RecoveryStrategy;
  useBaseTimetable?: boolean;
  events?: { resourceId: string; affectedSlots: TimeSlot[] }[];
  seed?: number;
  severity?: number;
  categories?: ChaosCategory[];
}) =>
  reqJson<{ scenario: ChaosScenario; result: SimulationResult }>('/api/chaos/simulate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

export const launchBatchSimulation = (payload: {
  name?: string;
  seed: number;
  count: number;
  minSeverity: number;
  maxSeverity: number;
  categories: ChaosCategory[];
  strategy: RecoveryStrategy;
  useBaseTimetable: boolean;
}) =>
  reqJson<{ job: SimulationJob }>('/api/chaos/batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

export const cancelJob = (jobId: string) =>
  reqJson<{ job: SimulationJob }>(`/api/chaos/jobs/${encodeURIComponent(jobId)}/cancel`, {
    method: 'POST',
  });

export const runAdversarialTest = (payload: {
  maxCombinationSize: number;
  maxEvaluations: number;
  strategy: RecoveryStrategy;
}) =>
  reqJson<{ report: AdversarialReport }>('/api/chaos/adversarial', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

export const clearChaosHistory = () =>
  reqJson<{ ok: boolean }>('/api/chaos/reset', { method: 'DELETE' });

export const fetchAnalytics = (threshold = 80) =>
  reqJson<ResilienceAnalytics>(`/api/analytics?threshold=${encodeURIComponent(threshold)}`);

export const fetchRadar = () => reqJson<ImpactRadarReport>('/api/radar');

export const evaluateOptimizer = (payload: {
  weights: ObjectiveWeights;
  testScenarioCount: number;
  seed: number;
  disruptionMessage?: string;
}) =>
  reqJson<OptimizerReport>('/api/optimizer/evaluate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

export const fetchAIExplanation = (payload: {
  kind: 'simulation' | 'coordinator_report';
  resultId?: string;
  thresholdPct?: number;
}) =>
  reqJson<{ text: string; source: string }>('/api/ai/explain', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

export const addResource = (payload: {
  name: string;
  type: 'teacher' | 'room';
  roomKind?: 'classroom' | 'lab';
  preferredSubjects?: string[];
}) =>
  reqJson<StatePayload>('/api/resources', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

export const deleteResource = (id: string) =>
  reqJson<StatePayload>(`/api/resources/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });

export const toggleAvailability = (payload: {
  resourceId: string;
  slot: TimeSlot;
  free: boolean;
}) =>
  reqJson<StatePayload>('/api/availability', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

export const addTimetableEntry = (payload: {
  slot: TimeSlot;
  className: string;
  subject: string;
  teacherId: string;
  roomId: string;
  requiresLab: boolean;
}) =>
  reqJson<StatePayload>('/api/timetable', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

export const deleteTimetableEntry = (id: string) =>
  reqJson<StatePayload>(`/api/timetable/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
