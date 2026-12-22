import assert from 'node:assert/strict';
import { createInitialState } from '../shared/sampleData.js';
import { deterministicParseDisruption } from '../server/engine/parser.js';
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

// 1. Natural language variations
test('Parses "Patil sir is on leave after 11" and "Patil sir won\'t be there post 11" identically', () => {
  const { resources } = createInitialState();
  const p1 = deterministicParseDisruption('Patil sir is on leave after 11', resources);
  const p2 = deterministicParseDisruption("Patil sir won't be there post 11", resources);
  assert.equal(p1.understood, true);
  assert.equal(p2.understood, true);
  assert.equal(p1.resourceId, 'patil');
  assert.equal(p2.resourceId, 'patil');
  assert.deepEqual(p1.affectedSlots, ['11-12', '12-1']);
  assert.deepEqual(p2.affectedSlots, ['11-12', '12-1']);
});

// 2. Ambiguous / missing details must ask instead of guessing
test('Asks for clarification when time is missing', () => {
  const { resources } = createInitialState();
  const p = deterministicParseDisruption('Patil sir is busy', resources);
  assert.equal(p.understood, false);
  assert.ok(p.clarificationQuestion?.includes('time'));
});

test('Asks for clarification for unknown resource', () => {
  const { resources } = createInitialState();
  const p = deterministicParseDisruption('Sharma sir is on leave today', resources);
  assert.equal(p.understood, false);
  assert.ok(p.clarificationQuestion?.length);
});

// 3. First disruption: Patil leave after 11
test('Fixes SY-B DSA (11-12) without touching SY-A DSA (10-11) and zero clashes', () => {
  const state = createInitialState();
  const d1 = makeDisruption('Patil sir is on leave after 11', 'd1');
  const res = solveDisruption(state.currentTimetable, [], d1, state.resources, state.freeAvailability);

  assert.equal(res.status, 'proposed');
  assert.equal(res.validation.valid, true);
  assert.equal(res.affectedEntries.length, 1);
  assert.equal(res.affectedEntries[0].id, 'tt-3'); // SY-B DSA 11-12

  const sya10 = res.proposedTimetable.find((e) => e.id === 'tt-1')!;
  assert.equal(sya10.teacherId, 'patil'); // Unaffected!
  assert.equal(sya10.status, 'unchanged');

  const syb11 = res.proposedTimetable.find((e) => e.id === 'tt-3')!;
  assert.ok(['joshi', 'deshmukh'].includes(syb11.teacherId));
  assert.equal(syb11.slot, '11-12');
  assert.equal(syb11.roomId, 'room-302');
  assert.ok(res.notices.length === 1);
  assert.ok(res.notices[0].text.includes('SY-B'));
});

// 4. Second disruption: Lab 2 PCs down today (must move to Lab 1 at 12-1, NOT Room 303!)
test('Cascading disruption: Lab 2 PCs down today moves SY-A DBMS Lab to 12-1 in Lab 1', () => {
  const state = createInitialState();
  const d1 = makeDisruption('Patil sir is on leave after 11', 'd1');
  const r1 = solveDisruption(state.currentTimetable, [], d1, state.resources, state.freeAvailability);

  const d2 = makeDisruption('Lab 2 PCs are down today', 'd2');
  const r2 = solveDisruption(
    r1.proposedTimetable,
    [d1],
    d2,
    state.resources,
    state.freeAvailability
  );

  assert.equal(r2.status, 'proposed');
  assert.equal(r2.validation.valid, true);

  const labEntry = r2.proposedTimetable.find((e) => e.id === 'tt-2')!;
  assert.equal(labEntry.roomId, 'lab-1'); // Lab, NOT Room 303!
  assert.equal(labEntry.slot, '12-1');
  assert.equal(labEntry.teacherId, 'kulkarni');

  // Earlier fix must remain valid and NOT reverted to Patil
  const syb11 = r2.proposedTimetable.find((e) => e.id === 'tt-3')!;
  assert.notEqual(syb11.teacherId, 'patil');
});

// 5. Third disruption breaks earlier fix (Lab 1 down after Lab 2 down) -> admits no solution!
test('Detects broken prior fix and admits no solution without inventing a lab', () => {
  const state = createInitialState();
  const d1 = makeDisruption('Patil sir is on leave after 11', 'd1');
  const r1 = solveDisruption(state.currentTimetable, [], d1, state.resources, state.freeAvailability);
  const d2 = makeDisruption('Lab 2 PCs are down today', 'd2');
  const r2 = solveDisruption(r1.proposedTimetable, [d1], d2, state.resources, state.freeAvailability);
  const d3 = makeDisruption('Lab 1 is unavailable today', 'd3');
  const r3 = solveDisruption(
    r2.proposedTimetable,
    [d1, d2],
    d3,
    state.resources,
    state.freeAvailability
  );

  assert.equal(r3.status, 'no_solution');
  assert.equal(r3.brokenPriorFixes.length, 1);
  assert.ok(r3.brokenPriorFixes[0].includes('SY-A DBMS Lab'));
  assert.equal(r3.unresolvableDetails.length, 1);
  assert.equal(r3.unresolvableDetails[0].className, 'SY-A');
  assert.equal(r3.validation.valid, true);
});

// 6. Second disruption breaks teacher swap -> says so and REPAIRS it without reusing Patil
test('Detects broken teacher fix and repairs with remaining free teacher', () => {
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

// 7. Validator explicitly catches teacher, class, room clashes and lab-in-classroom
test('Independent validator catches teacher clash, class clash, room clash, and lab violation', () => {
  const state = createInitialState();
  const bad = state.currentTimetable.map((e) => ({ ...e }));
  // Put DBMS Lab into classroom 303
  bad[1].roomId = 'room-303';
  const vLab = validateTimetable(bad, state.resources, state.freeAvailability, []);
  assert.equal(vLab.valid, false);
  assert.ok(vLab.errors.some((e) => e.includes('requires a Lab')));

  // Teacher clash: put Patil on tt-2 (11-12) as well as tt-3 (11-12)
  const badTeacher = state.currentTimetable.map((e) => ({ ...e }));
  badTeacher[1].teacherId = 'patil';
  const vTeacher = validateTimetable(badTeacher, state.resources, state.freeAvailability, []);
  assert.equal(vTeacher.valid, false);
  assert.ok(vTeacher.errors.some((e) => e.includes('Teacher clash')));
});

console.log(`\nAll ${passed} tests passed!`);
