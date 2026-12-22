import {
  AvailabilityEntry,
  Disruption,
  ORDERED_SLOTS,
  Resource,
  SLOT_LABELS,
  TimeSlot,
  TimetableEntry,
  ValidationResult,
} from '../../shared/types.js';

export function buildAvailabilitySet(entries: AvailabilityEntry[]): Set<string> {
  return new Set(entries.map((a) => `${a.resourceId}@${a.slot}`));
}

export function buildDisruptionSet(disruptions: Disruption[]): Set<string> {
  const set = new Set<string>();
  for (const d of disruptions) {
    for (const slot of d.affectedSlots) {
      set.add(`${d.resourceId}@${slot}`);
    }
  }
  return set;
}

/**
 * Rule from AIgnite 2026 PDF:
 * A teacher or room is allowed in a slot ONLY if:
 *  - It is NOT disrupted in that slot, AND
 *  - Either it is keeping its own original assignment (same entry & same slot),
 *    OR it is explicitly listed in the free availability table for that slot.
 */
export function isResourceAvailableForEntry(
  resourceId: string,
  slot: TimeSlot,
  entry: TimetableEntry,
  availabilitySet: Set<string>,
  disruptionSet: Set<string>
): boolean {
  if (disruptionSet.has(`${resourceId}@${slot}`)) {
    return false;
  }
  const isOwnOriginal =
    slot === entry.originalSlot &&
    (resourceId === entry.originalTeacherId || resourceId === entry.originalRoomId);
  if (isOwnOriginal) {
    return true;
  }
  return availabilitySet.has(`${resourceId}@${slot}`);
}

/**
 * Independent deterministic clash & hard-constraint validator.
 * Never relies on any AI output.
 */
export function validateTimetable(
  timetable: TimetableEntry[],
  resources: Resource[],
  freeAvailability: AvailabilityEntry[],
  activeDisruptions: Disruption[]
): ValidationResult {
  const errors: string[] = [];
  const resourceMap = new Map(resources.map((r) => [r.id, r]));
  const availabilitySet = buildAvailabilitySet(freeAvailability);
  const disruptionSet = buildDisruptionSet(activeDisruptions);

  const teacherSlotMap = new Map<string, TimetableEntry>();
  const classSlotMap = new Map<string, TimetableEntry>();
  const roomSlotMap = new Map<string, TimetableEntry>();

  const checkedRules = [
    'Zero teacher clashes (1 teacher, 2 classes at same time)',
    'Zero student-class clashes (1 class, 2 lectures at same time)',
    'Zero room clashes (1 room, 2 classes at same time)',
    'Lab sessions must use a Lab room (not an ordinary classroom)',
    'Resources only used in original slot or explicitly listed free periods',
    'All active disruptions respected (no disrupted teacher/room assigned)',
    'No invented/unknown teachers or rooms',
  ];

  // Validate only scheduled entries (unresolvable entries stay flagged, not given fake resources)
  const activeEntries = timetable.filter((e) => e.status !== 'unresolvable');

  for (const entry of activeEntries) {
    const teacher = resourceMap.get(entry.teacherId);
    const room = resourceMap.get(entry.roomId);

    if (!teacher || teacher.type !== 'teacher') {
      errors.push(
        `Invalid teacher "${entry.teacherId}" assigned to ${entry.className} ${entry.subject} (${SLOT_LABELS[entry.slot]}).`
      );
      continue;
    }

    if (!room || room.type !== 'room') {
      errors.push(
        `Invalid room "${entry.roomId}" assigned to ${entry.className} ${entry.subject} (${SLOT_LABELS[entry.slot]}).`
      );
      continue;
    }

    if (!ORDERED_SLOTS.includes(entry.slot)) {
      errors.push(`Invalid time slot "${entry.slot}" for ${entry.className} ${entry.subject}.`);
      continue;
    }

    // Hard rule: Lab session requires a lab
    if (entry.requiresLab && room.roomKind !== 'lab') {
      errors.push(
        `Room suitability violation: ${entry.className} ${entry.subject} (${SLOT_LABELS[entry.slot]}) requires a Lab, but ${room.name} is a classroom.`
      );
    }

    // Hard rule: Disruptions respected
    if (disruptionSet.has(`${entry.teacherId}@${entry.slot}`)) {
      errors.push(
        `Disruption violation: ${teacher.name} is unavailable during ${SLOT_LABELS[entry.slot]} (${entry.className} ${entry.subject}).`
      );
    }
    if (disruptionSet.has(`${entry.roomId}@${entry.slot}`)) {
      errors.push(
        `Disruption violation: ${room.name} is unavailable during ${SLOT_LABELS[entry.slot]} (${entry.className} ${entry.subject}).`
      );
    }

    // Hard rule: Availability table respected
    const teacherAllowed =
      (entry.teacherId === entry.originalTeacherId && entry.slot === entry.originalSlot) ||
      availabilitySet.has(`${entry.teacherId}@${entry.slot}`);
    if (!teacherAllowed) {
      errors.push(
        `Availability violation: ${teacher.name} is NOT listed as free during ${SLOT_LABELS[entry.slot]} (${entry.className} ${entry.subject}).`
      );
    }

    const roomAllowed =
      (entry.roomId === entry.originalRoomId && entry.slot === entry.originalSlot) ||
      availabilitySet.has(`${entry.roomId}@${entry.slot}`);
    if (!roomAllowed) {
      errors.push(
        `Availability violation: ${room.name} is NOT listed as free during ${SLOT_LABELS[entry.slot]} (${entry.className} ${entry.subject}).`
      );
    }

    // Clash 1: Teacher double-booking
    const tKey = `${entry.teacherId}@${entry.slot}`;
    if (teacherSlotMap.has(tKey)) {
      const other = teacherSlotMap.get(tKey)!;
      errors.push(
        `Teacher clash: ${teacher.name} assigned to both ${other.className} (${other.subject}) and ${entry.className} (${entry.subject}) at ${SLOT_LABELS[entry.slot]}.`
      );
    } else {
      teacherSlotMap.set(tKey, entry);
    }

    // Clash 2: Class double-booking
    const cKey = `${entry.className}@${entry.slot}`;
    if (classSlotMap.has(cKey)) {
      const other = classSlotMap.get(cKey)!;
      errors.push(
        `Class clash: ${entry.className} has both ${other.subject} and ${entry.subject} at ${SLOT_LABELS[entry.slot]}.`
      );
    } else {
      classSlotMap.set(cKey, entry);
    }

    // Clash 3: Room double-booking
    const rKey = `${entry.roomId}@${entry.slot}`;
    if (roomSlotMap.has(rKey)) {
      const other = roomSlotMap.get(rKey)!;
      errors.push(
        `Room clash: ${room.name} assigned to both ${other.className} (${other.subject}) and ${entry.className} (${entry.subject}) at ${SLOT_LABELS[entry.slot]}.`
      );
    } else {
      roomSlotMap.set(rKey, entry);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    checkedRules,
  };
}
