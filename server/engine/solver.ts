import {
  AnalysisResponse,
  AnalysisStatus,
  AvailabilityEntry,
  ChangeKind,
  ChangeProposal,
  Disruption,
  ORDERED_SLOTS,
  RecoveryStrategy,
  Resource,
  SLOT_LABELS,
  SLOT_SHORT_LABELS,
  TimeSlot,
  TimetableEntry,
  UnresolvableDetail,
} from '../../shared/types.js';
import { generateStudentNotices } from './notices.js';
import {
  buildAvailabilitySet,
  buildDisruptionSet,
  isResourceAvailableForEntry,
  validateTimetable,
} from './validator.js';

interface Candidate {
  slot: TimeSlot;
  teacherId: string;
  roomId: string;
  score: number;
  kind: ChangeKind;
  reason: string;
}

interface SearchState {
  assignments: Map<string, Candidate | null>;
  solvedCount: number;
  totalScore: number;
}

export interface StrategyWeights {
  label: string;
  description: string;
  teacherChangePenalty: number;
  roomChangePenalty: number;
  timeShiftPenalty: number;
  subjectAffinityBonus: number;
  teacherLoadPenalty: number;
}

export const STRATEGY_WEIGHTS: Record<RecoveryStrategy, StrategyWeights> = {
  balanced: {
    label: 'Balanced Recovery',
    description: 'Default minimum disruption score balancing teacher continuity, room stability, and faculty workload.',
    teacherChangePenalty: 10,
    roomChangePenalty: 10,
    timeShiftPenalty: 50,
    subjectAffinityBonus: 3,
    teacherLoadPenalty: 1,
  },
  minimum_changes: {
    label: 'Minimum Timetable Changes',
    description: 'Strictly minimizes number of edited fields and time shifts, keeping schedules visually close to original.',
    teacherChangePenalty: 10,
    roomChangePenalty: 10,
    timeShiftPenalty: 60,
    subjectAffinityBonus: 1,
    teacherLoadPenalty: 0,
  },
  student_first: {
    label: 'Student-First Recovery',
    description: 'Heavily penalizes moving class times or rooms so students avoid waiting gaps and room hunting.',
    teacherChangePenalty: 8,
    roomChangePenalty: 22,
    timeShiftPenalty: 85,
    subjectAffinityBonus: 4,
    teacherLoadPenalty: 0,
  },
  faculty_first: {
    label: 'Faculty-First Recovery',
    description: 'Strongly preserves assigned faculty and distributes extra substitutions toward less-loaded teachers.',
    teacherChangePenalty: 35,
    roomChangePenalty: 6,
    timeShiftPenalty: 38,
    subjectAffinityBonus: 5,
    teacherLoadPenalty: 5,
  },
};

function getResource(resources: Resource[], id: string): Resource {
  return resources.find((r) => r.id === id)!;
}

function explainCandidate(
  entry: TimetableEntry,
  slot: TimeSlot,
  teacher: Resource,
  room: Resource,
  wasPriorFixBroken: boolean,
  activeLoad: Map<string, number>,
  strategy: RecoveryStrategy
): { kind: ChangeKind; reason: string } {
  const sameSlot = slot === entry.slot;
  const sameTeacher = teacher.id === entry.teacherId;
  const sameRoom = room.id === entry.roomId;
  const slotLabel = SLOT_LABELS[slot];

  const reasons: string[] = [];

  if (!sameTeacher) {
    const load = activeLoad.get(teacher.id) ?? 0;
    const affinity =
      teacher.preferredSubjects?.includes(entry.subject)
        ? ` and teaches ${entry.subject}`
        : '';
    reasons.push(
      `${teacher.name} is listed free during ${slotLabel}${affinity}${
        load === 0 ? ' with no other classes scheduled' : ` (${load} other class${load === 1 ? '' : 'es'} today)`
      }`
    );
  }

  if (!sameRoom) {
    const roomTypeNote = entry.requiresLab ? 'is a Lab (required for this session) and ' : '';
    reasons.push(`${room.name} ${roomTypeNote}is listed free during ${slotLabel}`);
  }

  if (!sameSlot) {
    reasons.push(
      `moved from ${SLOT_SHORT_LABELS[entry.slot]} to ${SLOT_SHORT_LABELS[slot]} because no valid ${
        entry.requiresLab ? 'lab' : 'replacement'
      } was free at ${SLOT_SHORT_LABELS[entry.slot]}; ${entry.className} has no clash at ${slotLabel}`
    );
    if (sameTeacher) {
      reasons.push(`${teacher.name} is also listed free during ${slotLabel}`);
    }
  }

  const strategyTag = strategy !== 'balanced' ? ` [${STRATEGY_WEIGHTS[strategy].label}]` : '';

  if (wasPriorFixBroken) {
    return {
      kind: 'repair',
      reason: `Repaired earlier fix: ${reasons.join('; ')}.${strategyTag}`,
    };
  }

  if (!sameSlot) {
    return {
      kind: 'time_shift',
      reason: `${reasons.join('; ')}.${strategyTag}`,
    };
  }

  if (!sameTeacher && !sameRoom) {
    return { kind: 'teacher_and_room_swap', reason: `${reasons.join('; ')}.${strategyTag}` };
  }
  if (!sameTeacher) {
    return { kind: 'teacher_swap', reason: `${reasons.join('; ')}.${strategyTag}` };
  }
  return { kind: 'room_swap', reason: `${reasons.join('; ')}.${strategyTag}` };
}

function buildUnresolvableExplanation(
  entry: TimetableEntry,
  disruptions: Disruption[],
  resources: Resource[],
  freeAvailability: AvailabilityEntry[],
  currentTimetable: TimetableEntry[]
): UnresolvableDetail {
  const availabilitySet = buildAvailabilitySet(freeAvailability);
  const disruptionSet = buildDisruptionSet(disruptions);
  const teachers = resources.filter((r) => r.type === 'teacher');
  const rooms = resources.filter((r) => r.type === 'room');
  const disNames = disruptions.map((d) => d.resourceName).join(', ');

  const reasons: string[] = [];
  const suggestions: string[] = [];

  if (entry.requiresLab) {
    const freeLabsAnySlot = ORDERED_SLOTS.flatMap((slot) =>
      rooms
        .filter((r) => r.roomKind === 'lab')
        .filter((r) =>
          isResourceAvailableForEntry(r.id, slot, entry, availabilitySet, disruptionSet)
        )
        .filter(
          (r) =>
            !currentTimetable.some(
              (e) => e.id !== entry.id && e.status !== 'unresolvable' && e.slot === slot && e.roomId === r.id
            )
        )
        .map((r) => `${r.name} at ${SLOT_SHORT_LABELS[slot]}`)
    );

    if (freeLabsAnySlot.length === 0) {
      reasons.push(
        `No lab room is free and operational in any time slot (Lab sessions cannot be moved into an ordinary classroom).`
      );
      suggestions.push(
        'Convert to a theory/problem-solving session in a free classroom (e.g., Room 303) if approved by the HOD.'
      );
      suggestions.push('Postpone or reschedule the lab session to the next working day.');
    } else {
      reasons.push(
        `Lab(s) available (${freeLabsAnySlot.join(', ')}), but no free teacher or conflict-free slot exists for ${entry.className}.`
      );
      suggestions.push('Reassign an unscheduled faculty member externally or swap with a later day.');
    }
  } else {
    const freeTeachers = ORDERED_SLOTS.flatMap((slot) =>
      teachers
        .filter((t) =>
          isResourceAvailableForEntry(t.id, slot, entry, availabilitySet, disruptionSet)
        )
        .filter(
          (t) =>
            !currentTimetable.some(
              (e) => e.id !== entry.id && e.status !== 'unresolvable' && e.slot === slot && e.teacherId === t.id
            )
        )
        .map((t) => `${t.name} at ${SLOT_SHORT_LABELS[slot]}`)
    );

    const freeRooms = ORDERED_SLOTS.flatMap((slot) =>
      rooms
        .filter((r) =>
          isResourceAvailableForEntry(r.id, slot, entry, availabilitySet, disruptionSet)
        )
        .filter(
          (r) =>
            !currentTimetable.some(
              (e) => e.id !== entry.id && e.status !== 'unresolvable' && e.slot === slot && e.roomId === r.id
            )
        )
        .map((r) => `${r.name} at ${SLOT_SHORT_LABELS[slot]}`)
    );

    if (freeTeachers.length === 0) {
      reasons.push(
        `No free teacher is available in any valid period after accounting for ${disNames} unavailability and existing classes.`
      );
      suggestions.push('Cancel/merge the lecture or invite a guest/visiting faculty member.');
      suggestions.push('Use this slot for supervised self-study or tutorial practice.');
    } else if (freeRooms.length === 0) {
      reasons.push(`No free classroom is available in any valid period.`);
      suggestions.push('Combine batches in a larger hall or conduct the lecture online.');
    } else {
      reasons.push(
        `No clash-free combination of teacher, room, and time slot exists for ${entry.className} ${entry.subject}.`
      );
      suggestions.push('Manually adjust an unaffected lecture to free up the required teacher/room.');
    }
  }

  return {
    entryId: entry.id,
    className: entry.className,
    subject: entry.subject,
    slot: entry.slot,
    reason: reasons.join(' '),
    suggestions,
  };
}

/**
 * Solves one or more simultaneous disruptions against a timetable snapshot without mutating it.
 * Used by both Live Rescue (`solveDisruption`) and Chaos Simulator / Optimizer.
 */
export function solveDisruptionsBatch(
  currentTimetable: TimetableEntry[],
  activeDisruptions: Disruption[],
  newDisruptions: Disruption[],
  resources: Resource[],
  freeAvailability: AvailabilityEntry[],
  strategy: RecoveryStrategy = 'balanced'
): AnalysisResponse {
  const weights = STRATEGY_WEIGHTS[strategy] ?? STRATEGY_WEIGHTS.balanced;
  const allDisruptions = [...activeDisruptions, ...newDisruptions];
  const availabilitySet = buildAvailabilitySet(freeAvailability);
  const disruptionSet = buildDisruptionSet(allDisruptions);
  const newDisruptionSet = buildDisruptionSet(newDisruptions);
  const primaryDisruption = newDisruptions[0];

  const teachers = resources.filter((r) => r.type === 'teacher');
  const rooms = resources.filter((r) => r.type === 'room');

  const affectedEntries: TimetableEntry[] = [];
  const fixedEntries: TimetableEntry[] = [];
  const brokenPriorFixIds = new Set<string>();
  const brokenPriorFixes: string[] = [];

  for (const entry of currentTimetable) {
    const teacherHitByNew = newDisruptionSet.has(`${entry.teacherId}@${entry.slot}`);
    const roomHitByNew = newDisruptionSet.has(`${entry.roomId}@${entry.slot}`);
    const isHit = teacherHitByNew || roomHitByNew;
    const isPreviouslyUnresolvable = entry.status === 'unresolvable';

    if (isHit) {
      affectedEntries.push(entry);
      if (entry.status === 'modified' || entry.status === 'repaired') {
        brokenPriorFixIds.add(entry.id);
        const brokenResourceName = teacherHitByNew
          ? getResource(resources, entry.teacherId).name
          : getResource(resources, entry.roomId).name;
        brokenPriorFixes.push(
          `Previously applied fix for ${entry.className} ${entry.subject} (${SLOT_SHORT_LABELS[entry.slot]}, ${getResource(resources, entry.teacherId).name}, ${getResource(resources, entry.roomId).name}) is no longer valid because ${brokenResourceName} is unavailable during ${SLOT_LABELS[entry.slot]}.`
        );
      }
    } else if (isPreviouslyUnresolvable) {
      affectedEntries.push(entry);
    } else {
      fixedEntries.push(entry);
    }
  }

  if (affectedEntries.length === 0) {
    const validation = validateTimetable(
      currentTimetable,
      resources,
      freeAvailability,
      allDisruptions
    );
    const label = newDisruptions.map((d) => `${d.resourceName} (${d.scopeDescription})`).join(', ');
    return {
      status: 'no_impact',
      rawText: primaryDisruption?.rawText ?? label,
      disruption: primaryDisruption,
      affectedEntries: [],
      brokenPriorFixes: [],
      changes: [],
      proposedTimetable: currentTimetable.map((e) => ({ ...e })),
      validation,
      disruptionScore: 0,
      notices: [],
      summary: `${label} unavailable, but no scheduled class is affected. Today's timetable remains valid.`,
      parserSource: primaryDisruption?.parserSource ?? 'deterministic',
      unresolvableDetails: [],
      strategy,
      canApply: true,
      isIncomplete: false,
    };
  }

  const teacherLoad = new Map<string, number>();
  for (const e of fixedEntries) {
    teacherLoad.set(e.teacherId, (teacherLoad.get(e.teacherId) ?? 0) + 1);
  }

  const candidateMap = new Map<string, Candidate[]>();

  for (const entry of affectedEntries) {
    const candidates: Candidate[] = [];
    const wasBroken = brokenPriorFixIds.has(entry.id);

    for (const slot of ORDERED_SLOTS) {
      if (fixedEntries.some((f) => f.slot === slot && f.className === entry.className)) {
        continue;
      }

      for (const teacher of teachers) {
        if (!isResourceAvailableForEntry(teacher.id, slot, entry, availabilitySet, disruptionSet)) {
          continue;
        }
        if (fixedEntries.some((f) => f.slot === slot && f.teacherId === teacher.id)) {
          continue;
        }

        for (const room of rooms) {
          if (entry.requiresLab && room.roomKind !== 'lab') {
            continue;
          }
          if (!isResourceAvailableForEntry(room.id, slot, entry, availabilitySet, disruptionSet)) {
            continue;
          }
          if (fixedEntries.some((f) => f.slot === slot && f.roomId === room.id)) {
            continue;
          }

          let score = 0;
          if (teacher.id !== entry.teacherId) score += weights.teacherChangePenalty;
          if (room.id !== entry.roomId) score += weights.roomChangePenalty;
          if (slot !== entry.slot) score += weights.timeShiftPenalty;

          if (teacher.preferredSubjects?.includes(entry.subject)) {
            score -= weights.subjectAffinityBonus;
          }
          if (teacher.id !== entry.teacherId) {
            score += (teacherLoad.get(teacher.id) ?? 0) * weights.teacherLoadPenalty;
          }

          score = Math.max(1, score);

          const { kind, reason } = explainCandidate(
            entry,
            slot,
            teacher,
            room,
            wasBroken,
            teacherLoad,
            strategy
          );

          candidates.push({
            slot,
            teacherId: teacher.id,
            roomId: room.id,
            score,
            kind,
            reason,
          });
        }
      }
    }

    candidates.sort((a, b) => a.score - b.score);
    candidateMap.set(entry.id, candidates);
  }

  let best: SearchState = {
    assignments: new Map(),
    solvedCount: -1,
    totalScore: Number.POSITIVE_INFINITY,
  };

  const usedTeacher = new Set<string>();
  const usedClass = new Set<string>();
  const usedRoom = new Set<string>();
  const current = new Map<string, Candidate | null>();

  function dfs(index: number, solvedCount: number, totalScore: number) {
    const remaining = affectedEntries.length - index;
    if (solvedCount + remaining < best.solvedCount) return;
    if (solvedCount + remaining === best.solvedCount && totalScore >= best.totalScore) return;

    if (index === affectedEntries.length) {
      if (
        solvedCount > best.solvedCount ||
        (solvedCount === best.solvedCount && totalScore < best.totalScore)
      ) {
        best = {
          assignments: new Map(current),
          solvedCount,
          totalScore,
        };
      }
      return;
    }

    const entry = affectedEntries[index];
    const candidates = candidateMap.get(entry.id) ?? [];

    for (const c of candidates) {
      const tKey = `${c.teacherId}@${c.slot}`;
      const cKey = `${entry.className}@${c.slot}`;
      const rKey = `${c.roomId}@${c.slot}`;

      if (usedTeacher.has(tKey) || usedClass.has(cKey) || usedRoom.has(rKey)) {
        continue;
      }

      usedTeacher.add(tKey);
      usedClass.add(cKey);
      usedRoom.add(rKey);
      current.set(entry.id, c);

      dfs(index + 1, solvedCount + 1, totalScore + c.score);

      usedTeacher.delete(tKey);
      usedClass.delete(cKey);
      usedRoom.delete(rKey);
      current.delete(entry.id);
    }

    current.set(entry.id, null);
    dfs(index + 1, solvedCount, totalScore);
    current.delete(entry.id);
  }

  dfs(0, 0, 0);

  const proposedTimetable: TimetableEntry[] = [];
  const changes: ChangeProposal[] = [];
  const unresolvableDetails: UnresolvableDetail[] = [];

  for (const entry of currentTimetable) {
    if (!best.assignments.has(entry.id)) {
      proposedTimetable.push({ ...entry });
      continue;
    }

    const choice = best.assignments.get(entry.id);
    const wasBroken = brokenPriorFixIds.has(entry.id);
    const priorNote = wasBroken
      ? brokenPriorFixes.find((m) => m.includes(`${entry.className} ${entry.subject}`))
      : undefined;

    if (!choice) {
      const detail = buildUnresolvableExplanation(
        entry,
        newDisruptions,
        resources,
        freeAvailability,
        currentTimetable
      );
      unresolvableDetails.push(detail);

      proposedTimetable.push({
        ...entry,
        status: 'unresolvable',
        changeReason: detail.reason,
        lastModifiedByDisruptionId: primaryDisruption?.id,
      });

      changes.push({
        entryId: entry.id,
        className: entry.className,
        subject: entry.subject,
        before: { slot: entry.slot, teacherId: entry.teacherId, roomId: entry.roomId },
        after: null,
        kind: 'unresolvable',
        reason: detail.reason,
        wasPriorFixBroken: wasBroken,
        priorFixBrokenNote: priorNote,
      });
    } else {
      proposedTimetable.push({
        ...entry,
        slot: choice.slot,
        teacherId: choice.teacherId,
        roomId: choice.roomId,
        status: wasBroken ? 'repaired' : 'modified',
        changeReason: choice.reason,
        lastModifiedByDisruptionId: primaryDisruption?.id,
      });

      changes.push({
        entryId: entry.id,
        className: entry.className,
        subject: entry.subject,
        before: { slot: entry.slot, teacherId: entry.teacherId, roomId: entry.roomId },
        after: { slot: choice.slot, teacherId: choice.teacherId, roomId: choice.roomId },
        kind: choice.kind,
        reason: choice.reason,
        wasPriorFixBroken: wasBroken,
        priorFixBrokenNote: priorNote,
      });
    }
  }

  const validation = validateTimetable(
    proposedTimetable,
    resources,
    freeAvailability,
    allDisruptions
  );

  const notices = generateStudentNotices(changes, resources);
  const solvedCount = changes.filter((c) => c.kind !== 'unresolvable').length;
  const unresolvableCount = unresolvableDetails.length;

  let status: AnalysisStatus;
  let summary: string;

  if (unresolvableCount === 0) {
    status = 'proposed';
    summary = `${solvedCount} affected class${solvedCount === 1 ? '' : 'es'} resolved with zero clashes (Minimum Disruption Score: ${best.totalScore}).${
      brokenPriorFixes.length > 0 ? ` ${brokenPriorFixes.length} earlier fix repaired.` : ''
    }`;
  } else if (solvedCount > 0) {
    status = 'partial';
    const names = unresolvableDetails
      .map((u) => `${u.className} ${u.subject} (${SLOT_SHORT_LABELS[u.slot]})`)
      .join(', ');
    summary = `Partial fix: ${solvedCount} class${solvedCount === 1 ? '' : 'es'} resolved, but NO valid replacement exists for ${names}.`;
  } else {
    status = 'no_solution';
    const names = unresolvableDetails
      .map((u) => `${u.className} ${u.subject} (${SLOT_SHORT_LABELS[u.slot]})`)
      .join(', ');
    summary = `No valid solution found for ${names}. No teacher or room was invented.`;
  }

  return {
    status,
    rawText: primaryDisruption?.rawText ?? '',
    disruption: primaryDisruption,
    affectedEntries,
    brokenPriorFixes,
    changes,
    proposedTimetable,
    validation,
    disruptionScore: best.totalScore === Number.POSITIVE_INFINITY ? 0 : best.totalScore,
    notices,
    summary,
    parserSource: primaryDisruption?.parserSource ?? 'deterministic',
    unresolvableDetails,
    strategy,
    canApply: validation.valid,
    isIncomplete: unresolvableCount > 0,
  };
}

export function solveDisruption(
  currentTimetable: TimetableEntry[],
  activeDisruptions: Disruption[],
  newDisruption: Disruption,
  resources: Resource[],
  freeAvailability: AvailabilityEntry[],
  strategy: RecoveryStrategy = 'balanced'
): AnalysisResponse {
  return solveDisruptionsBatch(
    currentTimetable,
    activeDisruptions,
    [newDisruption],
    resources,
    freeAvailability,
    strategy
  );
}
