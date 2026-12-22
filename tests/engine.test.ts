import assert from 'node:assert/strict';
import { createInitialState } from '../shared/sampleData.js';
import { computeResilienceAnalytics } from '../server/engine/analytics.js';
import {
  buildManualScenario,
  generateBatchScenarios,
  generateRandomScenario,
  runAdversarialStressTest,
  runScenarioSimulation,
} from '../server/engine/chaos.js';
import {
  explainSimulationResult,
  generateCoordinatorReport,
  parseNaturalLanguageScenario,
} from '../server/engine/ai.js';
import {
  computeStudentExperienceMetrics,
  evaluateStrategies,
} from '../server/engine/optimizer.js';
import { deterministicParseDisruption } from '../server/engine/parser.js';
import { buildImpactRadar } from '../server/engine/radar.js';
import { solveDisruption } from '../server/engine/solver.js';
import { validateTimetable } from '../server/engine/validator.js';
import { Disruption } from '../shared/types.js';

function makeDisruption(rawText: string, id: string): Disruption {
  const state = createInitialState();
  const parsed = deterministicParseDisruption(rawText, state.resources);
  assert.equal(parsed.understood, true, `Expected to understand: "${rawText}"`);
  return {
    id,
    rawText,
    resourceId: parsed.resourceId!,
    resourceName: parsed.resourceName!,
    resourceType: parsed.resourceType!,
    affectedSlots: parsed.affectedSlots!,
    scopeDescription: parsed.scopeDescription!,
    createdAt: new Date().toISOString(),
    parserSource: parsed.parserSource,
  };
}

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

async function testAsync(name: string, fn: () => Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

// ==========================================================
// Original Verified Core Regression Tests (1–8)
// ==========================================================

test('1. Parses "Patil sir is on leave after 11" and "Patil sir won\'t be there post 11" identically', () => {
  const { resources } = createInitialState();
  const p1 = deterministicParseDisruption('Patil sir is on leave after 11', resources);
  const p2 = deterministicParseDisruption("Patil sir won't be there post 11", resources);
  assert.equal(p1.understood, true);
  assert.equal(p2.understood, true);
  assert.equal(p1.resourceId, 'patil');
  assert.deepEqual(p1.affectedSlots, ['11-12', '12-1']);
  assert.deepEqual(p2.affectedSlots, ['11-12', '12-1']);
});

test('2. Asks for clarification when time is missing', () => {
  const { resources } = createInitialState();
  const p = deterministicParseDisruption('Patil sir is busy', resources);
  assert.equal(p.understood, false);
  assert.ok(p.clarificationQuestion?.includes('time'));
});

test('3. Asks for clarification for unknown resource', () => {
  const { resources } = createInitialState();
  const p = deterministicParseDisruption('Sharma sir is on leave today', resources);
  assert.equal(p.understood, false);
  assert.ok(p.clarificationQuestion?.length);
});

test('4. Fixes SY-B DSA (11-12) without touching SY-A DSA (10-11) and zero clashes', () => {
  const state = createInitialState();
  const d1 = makeDisruption('Patil sir is on leave after 11', 'd1');
  const res = solveDisruption(state.currentTimetable, [], d1, state.resources, state.freeAvailability);
  assert.equal(res.status, 'proposed');
  assert.equal(res.validation.valid, true);
  assert.equal(res.isIncomplete, false);
  assert.equal(res.affectedEntries.length, 1);
  assert.equal(res.affectedEntries[0].id, 'tt-3');
  const sya10 = res.proposedTimetable.find((e) => e.id === 'tt-1')!;
  assert.equal(sya10.teacherId, 'patil');
  assert.equal(sya10.status, 'unchanged');
  const syb11 = res.proposedTimetable.find((e) => e.id === 'tt-3')!;
  assert.ok(['joshi', 'deshmukh'].includes(syb11.teacherId));
});

test('5. Cascading disruption: Lab 2 PCs down today moves SY-A DBMS Lab to 12-1 in Lab 1', () => {
  const state = createInitialState();
  const d1 = makeDisruption('Patil sir is on leave after 11', 'd1');
  const r1 = solveDisruption(state.currentTimetable, [], d1, state.resources, state.freeAvailability);
  const d2 = makeDisruption('Lab 2 PCs are down today', 'd2');
  const r2 = solveDisruption(r1.proposedTimetable, [d1], d2, state.resources, state.freeAvailability);
  assert.equal(r2.status, 'proposed');
  assert.equal(r2.validation.valid, true);
  const labEntry = r2.proposedTimetable.find((e) => e.id === 'tt-2')!;
  assert.equal(labEntry.roomId, 'lab-1');
  assert.equal(labEntry.slot, '12-1');
  assert.equal(labEntry.teacherId, 'kulkarni');
  assert.notEqual(r2.proposedTimetable.find((e) => e.id === 'tt-3')!.teacherId, 'patil');
});

test('6. Detects broken prior fix and admits no solution without inventing a lab', () => {
  const state = createInitialState();
  const d1 = makeDisruption('Patil sir is on leave after 11', 'd1');
  const r1 = solveDisruption(state.currentTimetable, [], d1, state.resources, state.freeAvailability);
  const d2 = makeDisruption('Lab 2 PCs are down today', 'd2');
  const r2 = solveDisruption(r1.proposedTimetable, [d1], d2, state.resources, state.freeAvailability);
  const d3 = makeDisruption('Lab 1 is unavailable today', 'd3');
  const r3 = solveDisruption(r2.proposedTimetable, [d1, d2], d3, state.resources, state.freeAvailability);
  assert.equal(r3.status, 'no_solution');
  assert.equal(r3.isIncomplete, true);
  assert.equal(r3.brokenPriorFixes.length, 1);
  assert.equal(r3.unresolvableDetails[0].className, 'SY-A');
  assert.equal(r3.validation.valid, true);
});

test('7. Detects broken teacher fix and repairs with remaining free teacher', () => {
  const state = createInitialState();
  const d1 = makeDisruption('Patil sir is on leave after 11', 'd1');
  const r1 = solveDisruption(state.currentTimetable, [], d1, state.resources, state.freeAvailability);
  const pickedTeacher = r1.proposedTimetable.find((e) => e.id === 'tt-3')!.teacherId;
  const pickedName = state.resources.find((r) => r.id === pickedTeacher)!.name;
  const d2 = makeDisruption(`${pickedName} is on leave today`, 'd2');
  const r2 = solveDisruption(r1.proposedTimetable, [d1], d2, state.resources, state.freeAvailability);
  assert.ok(r2.brokenPriorFixes.length >= 1);
  const syb11 = r2.proposedTimetable.find((e) => e.id === 'tt-3')!;
  assert.notEqual(syb11.teacherId, 'patil');
  assert.notEqual(syb11.teacherId, pickedTeacher);
  assert.equal(syb11.status, 'repaired');
  assert.equal(r2.validation.valid, true);
});

test('8. Independent validator catches teacher clash and lab-in-classroom violation', () => {
  const state = createInitialState();
  const bad = state.currentTimetable.map((e) => ({ ...e }));
  bad[1].roomId = 'room-303';
  assert.equal(validateTimetable(bad, state.resources, state.freeAvailability, []).valid, false);
  const badTeacher = state.currentTimetable.map((e) => ({ ...e }));
  badTeacher[1].teacherId = 'patil';
  assert.equal(
    validateTimetable(badTeacher, state.resources, state.freeAvailability, []).valid,
    false
  );
});

// ==========================================================
// ClassRescue X Tests (9–16)
// ==========================================================

test('9. Seeded Chaos Scenario generation is strictly reproducible', () => {
  const state = createInitialState();
  const s1 = generateRandomScenario({ seed: 1337, severity: 2, index: 3 }, state);
  const s2 = generateRandomScenario({ seed: 1337, severity: 2, index: 3 }, state);
  assert.deepEqual(s1.events, s2.events);
  const s3 = generateRandomScenario({ seed: 9999, severity: 2, index: 3 }, state);
  assert.equal(s3.seed, 9999);
});

test('10. Chaos simulation NEVER mutates official timetable and catches partial recovery', () => {
  const state = createInitialState();
  const snapshotBefore = JSON.stringify(state.currentTimetable);
  const scenario = buildManualScenario(
    'Patil + Lab 1 + Lab 2 outage',
    [
      { resourceId: 'patil', affectedSlots: ['11-12'] },
      { resourceId: 'lab-1', affectedSlots: ['10-11', '11-12', '12-1'] },
      { resourceId: 'lab-2', affectedSlots: ['10-11', '11-12', '12-1'] },
    ],
    state
  );
  const result = runScenarioSimulation(scenario, state, 'test-run', 'balanced', true);
  assert.equal(JSON.stringify(state.currentTimetable), snapshotBefore);
  assert.equal(result.outcome, 'partial_recovery');
  assert.equal(result.recoveredSessions, 1);
  assert.equal(result.unresolvedSessions, 1);
  assert.equal(result.validationPassed, true);
});

test('11. Adversarial stress test finds minimal infeasible combinations with honest proof status', () => {
  const state = createInitialState();
  const { report, results } = runAdversarialStressTest(state, 'balanced', 2, 100);
  assert.equal(report.searchLimits.exhaustive, true);
  assert.ok(report.minimalInfeasible.length > 0);
  assert.ok(report.minimalInfeasible.some((f) => f.proofStatus === 'proven_minimal'));
  assert.ok(results.every((r) => r.validationPassed));
});

test('12. Property check: 25 random chaos batches always pass independent hard validation', () => {
  const state = createInitialState();
  const scenarios = generateBatchScenarios(
    2026,
    25,
    1,
    4,
    ['faculty_absence', 'room_unavailability', 'lab_failure'],
    state
  );
  for (const s of scenarios) {
    const r = runScenarioSimulation(s, state, 'prop-run', 'student_first', true);
    assert.equal(r.validationPassed, true, `Validation failed for ${s.name}`);
    assert.equal(r.affectedSessions, r.recoveredSessions + r.unresolvedSessions);
  }
});

test('13. Resilience analytics accurately computes metrics & breaking point strictly from records', () => {
  const state = createInitialState();
  const empty = computeResilienceAnalytics([], state.resources, 80);
  assert.equal(empty.totalScenariosEvaluated, 0);
  assert.equal(empty.breakingPointSeverity, null);

  const { results } = runAdversarialStressTest(state, 'balanced', 2, 100);
  const analytics = computeResilienceAnalytics(results, state.resources, 85);
  assert.equal(analytics.totalScenariosEvaluated, results.length);
  assert.ok(analytics.bottleneckResources.length > 0);
  assert.ok(analytics.breakingPointCurve.length >= 2);
});

test('14. Impact Radar computes traceable vulnerability scores & detects real nodes/edges', () => {
  const state = createInitialState();
  const radarNoSim = buildImpactRadar(state, []);
  assert.equal(radarNoSim.totalSimulationSamples, 0);
  assert.ok(radarNoSim.nodes.length >= 9);
  assert.ok(radarNoSim.edges.length > 0);
  assert.ok(radarNoSim.resourceRisks.every((r) => r.simulationSamples === 0));

  const { results } = runAdversarialStressTest(state, 'balanced', 2, 50);
  const radarWithSim = buildImpactRadar(state, results);
  assert.equal(radarWithSim.totalSimulationSamples, results.length);
  assert.ok(radarWithSim.resourceRisks.some((r) => r.simulationSamples > 0));
});

test('15. Optimizer evaluates all 4 strategies with documented J(T) & student metrics', () => {
  const state = createInitialState();
  const metrics = computeStudentExperienceMetrics(state.currentTimetable);
  assert.equal(metrics.unexpectedFreePeriods, 0);

  const d1 = makeDisruption('Patil sir is on leave after 11', 'd1');
  const report = evaluateStrategies(state, { alpha: 1, beta: 0.6, gamma: 0.25 }, 8, 42, d1);
  assert.equal(report.candidates.length, 4);
  assert.ok(report.candidates.every((c) => c.validation.valid));
  assert.ok(report.candidates[0].objectiveJ <= report.candidates[3].objectiveJ);
});

await testAsync('16. AI fallback handles NL chaos scenario, simulation explanation, and coordinator report safely', async () => {
  const state = createInitialState();
  const parsed = await parseNaturalLanguageScenario(
    'Patil on leave after 11 and Lab 2 down today',
    state
  );
  assert.ok(parsed.scenario);
  assert.equal(parsed.scenario.events.length, 2);

  const sim = runScenarioSimulation(parsed.scenario, state, 'ai-test', 'balanced', true);
  const exp = await explainSimulationResult(sim, state.resources);
  assert.ok(exp.text.length > 20);
  assert.equal(exp.source, 'deterministic');

  const analytics = computeResilienceAnalytics([sim], state.resources, 80);
  const report = await generateCoordinatorReport(analytics);
  assert.ok(report.text.includes('ClassRescue X'));
});

console.log(`\nAll ${passed} ClassRescue X tests passed!`);
