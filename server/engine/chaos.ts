import crypto from 'node:crypto';
import {
  AdversarialFinding,
  AdversarialReport,
  AppState,
  ChaosCategory,
  ChaosScenario,
  Disruption,
  ORDERED_SLOTS,
  RecoveryStrategy,
  Resource,
  SLOT_SHORT_LABELS,
  ScenarioEvent,
  SimulationOutcome,
  SimulationResult,
  TimeSlot,
} from '../../shared/types.js';
import { solveDisruptionsBatch } from './solver.js';

/**
 * Deterministic seeded PRNG (Mulberry32).
 * Identical seed + config + baseline always produces identical scenarios.
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function classifyCategory(resource: Resource): ChaosCategory {
  if (resource.type === 'teacher') return 'faculty_absence';
  return resource.roomKind === 'lab' ? 'lab_failure' : 'room_unavailability';
}

export function buildManualScenario(
  name: string,
  events: { resourceId: string; affectedSlots: TimeSlot[] }[],
  state: AppState,
  description = ''
): ChaosScenario {
  const resolvedEvents: ScenarioEvent[] = [];
  for (const e of events) {
    const resource = state.resources.find((r) => r.id === e.resourceId);
    if (!resource) {
      throw new Error(`Unknown resource ID: ${e.resourceId}`);
    }
    const slots = [...new Set(e.affectedSlots)].filter((s) => ORDERED_SLOTS.includes(s));
    if (slots.length === 0) {
      throw new Error(`At least one valid time slot is required for ${resource.name}.`);
    }
    const slotText =
      slots.length === ORDERED_SLOTS.length
        ? 'All day'
        : slots.map((s) => SLOT_SHORT_LABELS[s]).join(', ');
    resolvedEvents.push({
      resourceId: resource.id,
      resourceName: resource.name,
      resourceType: resource.type,
      affectedSlots: slots,
      category: classifyCategory(resource),
      label: `${resource.name} unavailable (${slotText})`,
    });
  }

  return {
    id: `scn-${crypto.randomUUID().slice(0, 8)}`,
    name: name.trim() || `Manual Scenario (${resolvedEvents.length} disruptions)`,
    description:
      description ||
      resolvedEvents.map((e) => e.label).join(' + '),
    source: 'manual',
    baselineVersion: state.version,
    severity: resolvedEvents.length,
    events: resolvedEvents,
    config: { manual: true },
    createdAt: new Date().toISOString(),
  };
}

export interface RandomScenarioConfig {
  seed: number;
  severity: number; // number of simultaneous disruptions (1..5)
  categories?: ChaosCategory[];
  allowFullDay?: boolean;
  index?: number;
}

export function generateRandomScenario(
  config: RandomScenarioConfig,
  state: AppState
): ChaosScenario {
  const rng = createSeededRng(config.seed + (config.index ?? 0) * 7919);
  const allowedCategories =
    config.categories && config.categories.length > 0
      ? config.categories
      : (['faculty_absence', 'room_unavailability', 'lab_failure'] as ChaosCategory[]);

  const pool = state.resources.filter((r) => allowedCategories.includes(classifyCategory(r)));
  const candidates = [...pool];
  const targetCount = Math.max(1, Math.min(config.severity, candidates.length));

  // Fisher-Yates shuffle with seeded RNG
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }

  const chosen = candidates.slice(0, targetCount);
  const events: ScenarioEvent[] = chosen.map((r) => {
    const roll = rng();
    let slots: TimeSlot[];
    if ((config.allowFullDay ?? true) && roll < 0.45) {
      slots = [...ORDERED_SLOTS];
    } else if (roll < 0.78) {
      const startIdx = Math.floor(rng() * ORDERED_SLOTS.length);
      slots = ORDERED_SLOTS.slice(startIdx);
    } else {
      const idx = Math.floor(rng() * ORDERED_SLOTS.length);
      slots = [ORDERED_SLOTS[idx]];
    }
    const slotText =
      slots.length === ORDERED_SLOTS.length
        ? 'All day'
        : slots.map((s) => SLOT_SHORT_LABELS[s]).join(', ');
    return {
      resourceId: r.id,
      resourceName: r.name,
      resourceType: r.type,
      affectedSlots: slots,
      category: classifyCategory(r),
      label: `${r.name} unavailable (${slotText})`,
    };
  });

  const idxSuffix = config.index !== undefined ? ` #${config.index + 1}` : '';
  return {
    id: `scn-${config.seed}-${config.index ?? 0}-${targetCount}`,
    name: `Seed ${config.seed} · Sev ${targetCount}${idxSuffix}`,
    description: events.map((e) => e.label).join(' + '),
    source: 'random',
    seed: config.seed,
    baselineVersion: state.version,
    severity: targetCount,
    events,
    config: { ...config },
    createdAt: new Date().toISOString(),
  };
}

export function generateBatchScenarios(
  seed: number,
  count: number,
  minSeverity: number,
  maxSeverity: number,
  categories: ChaosCategory[],
  state: AppState
): ChaosScenario[] {
  const safeCount = Math.max(1, Math.min(count, 60));
  const lo = Math.max(1, Math.min(minSeverity, maxSeverity));
  const hi = Math.max(lo, Math.min(maxSeverity, 5));
  const scenarios: ChaosScenario[] = [];
  const rng = createSeededRng(seed);

  for (let i = 0; i < safeCount; i++) {
    const severity = lo + Math.floor(rng() * (hi - lo + 1));
    scenarios.push(
      generateRandomScenario(
        { seed, severity, categories, index: i, allowFullDay: true },
        state
      )
    );
  }
  return scenarios;
}

/**
 * Runs a hypothetical scenario using the REAL exact backtracking solver and independent validator.
 * NEVER mutates the official timetable.
 */
export function runScenarioSimulation(
  scenario: ChaosScenario,
  state: AppState,
  runId: string,
  strategy: RecoveryStrategy = 'balanced',
  useBaseTimetable = true
): SimulationResult {
  const timetable = (useBaseTimetable ? state.baseTimetable : state.currentTimetable).map((e) => ({
    ...e,
  }));
  const activeDisruptions = useBaseTimetable ? [] : state.activeDisruptions;

  const syntheticDisruptions: Disruption[] = scenario.events.map((e, idx) => ({
    id: `${scenario.id}-ev-${idx}`,
    rawText: e.label,
    resourceId: e.resourceId,
    resourceName: e.resourceName,
    resourceType: e.resourceType,
    affectedSlots: e.affectedSlots,
    scopeDescription:
      e.affectedSlots.length === ORDERED_SLOTS.length
        ? 'All day (10:00–13:00)'
        : e.affectedSlots.map((s) => SLOT_SHORT_LABELS[s]).join(', '),
    createdAt: new Date().toISOString(),
    parserSource: 'deterministic',
  }));

  const start = performance.now();
  const analysis = solveDisruptionsBatch(
    timetable,
    activeDisruptions,
    syntheticDisruptions,
    state.resources,
    state.freeAvailability,
    strategy
  );
  const executionMs = Math.round((performance.now() - start) * 100) / 100;

  const affectedSessions = analysis.affectedEntries.length;
  const unresolvedSessions = analysis.unresolvableDetails.length;
  const recoveredSessions = Math.max(0, affectedSessions - unresolvedSessions);

  let outcome: SimulationOutcome;
  if (affectedSessions === 0) {
    outcome = 'no_impact';
  } else if (unresolvedSessions === 0) {
    outcome = 'full_recovery';
  } else if (recoveredSessions > 0) {
    outcome = 'partial_recovery';
  } else {
    outcome = 'unrecoverable';
  }

  return {
    id: `res-${crypto.randomUUID().slice(0, 8)}`,
    runId,
    scenarioId: scenario.id,
    scenarioName: scenario.name,
    severity: scenario.severity,
    seed: scenario.seed,
    events: scenario.events,
    outcome,
    validationPassed: analysis.validation.valid,
    affectedSessions,
    recoveredSessions,
    unresolvedSessions,
    recoveryCost: analysis.disruptionScore + unresolvedSessions * 200,
    timetableChanges: analysis.changes.filter((c) => c.kind !== 'unresolvable').length,
    executionMs,
    strategy,
    changes: analysis.changes,
    unresolvableDetails: analysis.unresolvableDetails,
    notices: analysis.notices,
    summary: analysis.summary,
    createdAt: new Date().toISOString(),
  };
}

function getCombinations<T>(items: T[], k: number): T[][] {
  if (k === 0) return [[]];
  if (items.length < k) return [];
  const result: T[][] = [];
  function backtrack(start: number, acc: T[]) {
    if (acc.length === k) {
      result.push([...acc]);
      return;
    }
    for (let i = start; i <= items.length - (k - acc.length); i++) {
      acc.push(items[i]);
      backtrack(i + 1, acc);
      acc.pop();
    }
  }
  backtrack(0, []);
  return result;
}

/**
 * Bounded Adversarial Stress Tester.
 * Exhaustively tests combinations up to `maxCombinationSize` (capped at `maxEvaluations`)
 * to find minimal infeasible disruption sets and worst-case recovery costs.
 */
export function runAdversarialStressTest(
  state: AppState,
  strategy: RecoveryStrategy = 'balanced',
  maxCombinationSize = 3,
  maxEvaluations = 140
): { report: AdversarialReport; scenarios: ChaosScenario[]; results: SimulationResult[] } {
  const runId = `adv-${crypto.randomUUID().slice(0, 8)}`;
  const safeMaxK = Math.max(1, Math.min(maxCombinationSize, 3));
  const resources = state.resources;

  const allCombos: Resource[][] = [];
  for (let k = 1; k <= safeMaxK; k++) {
    allCombos.push(...getCombinations(resources, k));
  }

  const totalPossibleInScope = allCombos.length;
  const toEvaluate = allCombos.slice(0, maxEvaluations);
  const exhaustive = toEvaluate.length === totalPossibleInScope;

  const scenarios: ChaosScenario[] = [];
  const results: SimulationResult[] = [];
  const minimalInfeasibleKeys = new Set<string>();
  const minimalInfeasible: AdversarialFinding[] = [];

  const appearanceCount = new Map<string, number>();
  const failureCount = new Map<string, number>();

  for (let i = 0; i < toEvaluate.length; i++) {
    const combo = toEvaluate[i];
    const events: ScenarioEvent[] = combo.map((r) => ({
      resourceId: r.id,
      resourceName: r.name,
      resourceType: r.type,
      affectedSlots: [...ORDERED_SLOTS],
      category: classifyCategory(r),
      label: `${r.name} unavailable (All day)`,
    }));

    const scenario: ChaosScenario = {
      id: `adv-scn-${i}-${combo.map((c) => c.id).join('_')}`,
      name: `All-day failure: ${combo.map((c) => c.name).join(' + ')}`,
      description: events.map((e) => e.label).join(' + '),
      source: 'adversarial',
      baselineVersion: state.version,
      severity: combo.length,
      events,
      config: { maxCombinationSize: safeMaxK, adversarial: true },
      createdAt: new Date().toISOString(),
    };

    const result = runScenarioSimulation(scenario, state, runId, strategy, true);
    scenarios.push(scenario);
    results.push(result);

    const isFail = result.outcome === 'unrecoverable' || result.outcome === 'partial_recovery';
    const comboIds = combo.map((c) => c.id).sort();

    for (const r of combo) {
      appearanceCount.set(r.id, (appearanceCount.get(r.id) ?? 0) + 1);
      if (isFail) {
        failureCount.set(r.id, (failureCount.get(r.id) ?? 0) + 1);
      }
    }

    // Minimal infeasible check: no strict subset already failed
    if (isFail) {
      const hasFailingSubset = [...minimalInfeasibleKeys].some((prevKey) => {
        const prevIds = prevKey.split('|');
        return prevIds.every((id) => comboIds.includes(id));
      });
      if (!hasFailingSubset) {
        minimalInfeasibleKeys.add(comboIds.join('|'));
        minimalInfeasible.push({
          rank: minimalInfeasible.length + 1,
          scenario,
          result,
          proofStatus: exhaustive ? 'proven_minimal' : 'bounded_heuristic',
          explanation: `${combo.map((c) => c.name).join(' + ')} causes ${result.outcome.replace('_', ' ')} (${result.unresolvedSessions} unresolved session${result.unresolvedSessions === 1 ? '' : 's'}) with no smaller failing subset in scope.`,
        });
      }
    }
  }

  // Sort worst-case recovery cost descending
  const paired = scenarios.map((scenario, idx) => ({ scenario, result: results[idx] }));
  const worstCaseCost: AdversarialFinding[] = [...paired]
    .sort((a, b) => b.result.recoveryCost - a.result.recoveryCost)
    .slice(0, 6)
    .map((p, idx) => ({
      rank: idx + 1,
      scenario: p.scenario,
      result: p.result,
      proofStatus: exhaustive ? 'proven_minimal' : 'bounded_heuristic',
      explanation: `Recovery cost ${p.result.recoveryCost} (${p.result.outcome.replace('_', ' ')}, ${p.result.timetableChanges} class${p.result.timetableChanges === 1 ? '' : 'es'} changed).`,
    }));

  const vulnerableResources = resources
    .map((r) => {
      const total = appearanceCount.get(r.id) ?? 0;
      const fails = failureCount.get(r.id) ?? 0;
      return {
        resourceId: r.id,
        resourceName: r.name,
        resourceType: r.type,
        failureAppearances: fails,
        totalAppearances: total,
        failureRatePct: total > 0 ? Math.round((fails / total) * 1000) / 10 : 0,
      };
    })
    .sort((a, b) => b.failureRatePct - a.failureRatePct || b.failureAppearances - a.failureAppearances);

  const summary = `Evaluated ${toEvaluate.length}/${totalPossibleInScope} all-day disruption combinations (max size ${safeMaxK}, ${
    exhaustive ? 'exhaustive within scope' : 'bounded heuristic'
  }). Found ${minimalInfeasible.length} minimal infeasible combination${
    minimalInfeasible.length === 1 ? '' : 's'
  }.`;

  return {
    report: {
      runId,
      searchLimits: {
        maxCombinationSize: safeMaxK,
        evaluatedCombinations: toEvaluate.length,
        totalPossibleInScope,
        exhaustive,
      },
      minimalInfeasible: minimalInfeasible.slice(0, 12),
      worstCaseCost,
      vulnerableResources,
      summary,
      createdAt: new Date().toISOString(),
    },
    scenarios,
    results,
  };
}
