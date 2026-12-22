import crypto from 'node:crypto';
import {
  AppState,
  ChangeProposal,
  ChaosScenario,
  Disruption,
  ORDERED_SLOTS,
  ObjectiveWeights,
  OptimizerCandidate,
  OptimizerReport,
  RecoveryStrategy,
  SLOT_START_HOUR,
  StudentExperienceMetrics,
  TimetableEntry,
} from '../../shared/types.js';
import { generateBatchScenarios, runScenarioSimulation } from './chaos.js';
import { STRATEGY_WEIGHTS, solveDisruption } from './solver.js';

/**
 * Computes real Student Experience Intelligence metrics for any timetable snapshot.
 */
export function computeStudentExperienceMetrics(
  timetable: TimetableEntry[]
): StudentExperienceMetrics {
  const byClass = new Map<string, TimetableEntry[]>();
  const roomChangesPerClass: Record<string, number> = {};
  const changesPerClass: Record<string, number> = {};

  for (const e of timetable) {
    if (e.status === 'unresolvable') continue;
    if (!byClass.has(e.className)) byClass.set(e.className, []);
    byClass.get(e.className)!.push(e);

    if (e.roomId !== e.originalRoomId) {
      roomChangesPerClass[e.className] = (roomChangesPerClass[e.className] ?? 0) + 1;
    }
    const modified =
      e.slot !== e.originalSlot ||
      e.teacherId !== e.originalTeacherId ||
      e.roomId !== e.originalRoomId;
    if (modified) {
      changesPerClass[e.className] = (changesPerClass[e.className] ?? 0) + 1;
    }
  }

  let unexpectedFreePeriods = 0;
  let maxConsecutiveLectures = 0;
  let earlyLateSessions = 0;

  for (const [, entries] of byClass) {
    const slotIndices = entries
      .map((e) => ORDERED_SLOTS.indexOf(e.slot))
      .sort((a, b) => a - b);

    // Count interior gaps between first and last lecture of that class
    if (slotIndices.length >= 2) {
      for (let i = 1; i < slotIndices.length; i++) {
        const gap = slotIndices[i] - slotIndices[i - 1] - 1;
        if (gap > 0) unexpectedFreePeriods += gap;
      }
    }

    // Max consecutive run
    let run = 1;
    let bestRun = slotIndices.length > 0 ? 1 : 0;
    for (let i = 1; i < slotIndices.length; i++) {
      if (slotIndices[i] === slotIndices[i - 1] + 1) {
        run += 1;
        if (run > bestRun) bestRun = run;
      } else {
        run = 1;
      }
    }
    if (bestRun > maxConsecutiveLectures) maxConsecutiveLectures = bestRun;

    // Early/late edge slots (10-11 or 12-1)
    for (const e of entries) {
      if (SLOT_START_HOUR[e.slot] === 12 || SLOT_START_HOUR[e.slot] === 10) {
        earlyLateSessions += 1;
      }
    }
  }

  const totalRoomChanges = Object.values(roomChangesPerClass).reduce((a, b) => a + b, 0);
  const totalChanges = Object.values(changesPerClass).reduce((a, b) => a + b, 0);

  // Documented composite inconvenience score D(T)
  const totalInconvenienceD =
    unexpectedFreePeriods * 15 +
    totalRoomChanges * 10 +
    totalChanges * 6 +
    Math.max(0, maxConsecutiveLectures - 2) * 12 +
    earlyLateSessions * 2;

  return {
    unexpectedFreePeriods,
    maxConsecutiveLectures,
    roomChangesPerClass,
    totalRoomChanges,
    earlyLateSessions,
    changesPerClass,
    totalInconvenienceD,
  };
}

/**
 * Evaluates all 4 recovery strategies against a disruption (if provided) and a reproducible
 * batch of chaos scenarios using the documented robust objective:
 *   J(T) = alpha * D(T) + beta * ExpectedRecoveryCost(T) + gamma * WorstCaseRecoveryCost(T)
 */
export function evaluateStrategies(
  state: AppState,
  weights: ObjectiveWeights = { alpha: 1, beta: 0.6, gamma: 0.25 },
  testScenarioCount = 12,
  seed = 42,
  targetDisruption?: Disruption,
  explicitScenarios?: ChaosScenario[]
): OptimizerReport {
  const strategies: RecoveryStrategy[] = [
    'balanced',
    'minimum_changes',
    'student_first',
    'faculty_first',
  ];

  const stressScenarios =
    explicitScenarios && explicitScenarios.length > 0
      ? explicitScenarios
      : generateBatchScenarios(
          seed,
          Math.max(4, Math.min(testScenarioCount, 30)),
          1,
          2,
          ['faculty_absence', 'room_unavailability', 'lab_failure'],
          state
        );

  const candidates: OptimizerCandidate[] = [];
  let unrecoverableInBaseline = false;

  for (const strategy of strategies) {
    let candidateTimetable = state.currentTimetable.map((e) => ({ ...e }));
    let changes: ChangeProposal[] = [];
    let validation = {
      valid: true,
      errors: [] as string[],
      checkedRules: [] as string[],
    };

    if (targetDisruption) {
      const solved = solveDisruption(
        state.currentTimetable,
        state.activeDisruptions,
        targetDisruption,
        state.resources,
        state.freeAvailability,
        strategy
      );
      candidateTimetable = solved.proposedTimetable;
      changes = solved.changes;
      validation = solved.validation;
      if (solved.isIncomplete) unrecoverableInBaseline = true;
    }

    const studentMetrics = computeStudentExperienceMetrics(candidateTimetable);
    const hypotheticalState: AppState = {
      ...state,
      baseTimetable: candidateTimetable,
      currentTimetable: candidateTimetable,
    };

    const simResults = stressScenarios.map((scn) =>
      runScenarioSimulation(scn, hypotheticalState, `opt-${strategy}`, strategy, true)
    );

    const costs = simResults.map((r) => r.recoveryCost);
    const expectedRecoveryCost =
      costs.length > 0
        ? Math.round((costs.reduce((a, b) => a + b, 0) / costs.length) * 100) / 100
        : 0;
    const worstCaseRecoveryCost = costs.length > 0 ? Math.max(...costs) : 0;
    const feasibleCount = simResults.filter(
      (r) => r.outcome === 'full_recovery' || r.outcome === 'no_impact'
    ).length;
    const feasibilityRatePct =
      simResults.length > 0
        ? Math.round((feasibleCount / simResults.length) * 1000) / 10
        : 100;

    const objectiveJ =
      Math.round(
        (weights.alpha * studentMetrics.totalInconvenienceD +
          weights.beta * expectedRecoveryCost +
          weights.gamma * worstCaseRecoveryCost) *
          100
      ) / 100;

    const wMeta = STRATEGY_WEIGHTS[strategy];
    candidates.push({
      id: `cand-${crypto.randomUUID().slice(0, 6)}`,
      strategy,
      label: wMeta.label,
      timetable: candidateTimetable,
      validation,
      changes,
      studentMetrics,
      inconvenienceD: studentMetrics.totalInconvenienceD,
      expectedRecoveryCost,
      worstCaseRecoveryCost,
      objectiveJ,
      feasibilityRatePct,
      optimalityNote:
        'Each individual scenario solve uses exact backtracking; overall strategy comparison evaluates the bounded scenario sample above.',
      explanation: `${wMeta.description} D(T)=${studentMetrics.totalInconvenienceD}, ExpectedCost=${expectedRecoveryCost}, WorstCase=${worstCaseRecoveryCost}, Feasibility=${feasibilityRatePct}%.`,
    });
  }

  candidates.sort((a, b) => a.objectiveJ - b.objectiveJ);
  const best = candidates[0];
  const worst = candidates[candidates.length - 1];

  const tradeOffSummary =
    best.strategy === worst.strategy || Math.abs(best.objectiveJ - worst.objectiveJ) < 0.01
      ? `All 4 strategies achieve equivalent J(T)=${best.objectiveJ} across the ${stressScenarios.length} tested scenarios (exact tie on this timetable).`
      : `${best.label} achieved the lowest J(T)=${best.objectiveJ} vs ${worst.label} (${worst.objectiveJ}) under weights α=${weights.alpha}, β=${weights.beta}, γ=${weights.gamma}.`;

  return {
    weights,
    formula: 'J(T) = α·D(T) + β·ExpectedRecoveryCost(T) + γ·WorstCaseRecoveryCost(T)',
    testedScenarioCount: stressScenarios.length,
    candidates,
    bestStrategy: best.strategy,
    tradeOffSummary,
    unrecoverableInBaseline,
  };
}
