import {
  ChangeProposal,
  Notice,
  Resource,
  SLOT_SHORT_LABELS,
} from '../../shared/types.js';

/**
 * Generates short, WhatsApp / class-group-ready student notices.
 * States: affected class, subject, time, and new teacher or room.
 */
export function generateStudentNotices(
  changes: ChangeProposal[],
  resources: Resource[]
): Notice[] {
  const resourceName = (id: string) => resources.find((r) => r.id === id)?.name ?? id;

  return changes.map((ch) => {
    const oldTime = SLOT_SHORT_LABELS[ch.before.slot];

    if (ch.kind === 'unresolvable' || !ch.after) {
      return {
        className: ch.className,
        subject: ch.subject,
        originalSlot: ch.before.slot,
        newSlot: null,
        type: 'unresolvable',
        text: `Notice (${ch.className}): ${ch.subject} scheduled at ${oldTime} is currently CANCELLED / ON HOLD — no free ${
          ch.reason.toLowerCase().includes('lab') ? 'lab' : 'teacher/room'
        } is available. Further updates will follow.`,
      };
    }

    const newTime = SLOT_SHORT_LABELS[ch.after.slot];
    const newTeacher = resourceName(ch.after.teacherId);
    const newRoom = resourceName(ch.after.roomId);
    const oldTeacher = resourceName(ch.before.teacherId);
    const oldRoom = resourceName(ch.before.roomId);

    const moved = ch.before.slot !== ch.after.slot;
    const teacherChanged = ch.before.teacherId !== ch.after.teacherId;
    const roomChanged = ch.before.roomId !== ch.after.roomId;

    const details: string[] = [];
    if (teacherChanged) details.push(`Teacher: ${newTeacher} (was ${oldTeacher})`);
    if (roomChanged) details.push(`Room: ${newRoom} (was ${oldRoom})`);
    if (!teacherChanged && !roomChanged) {
      details.push(`Teacher: ${newTeacher}, Room: ${newRoom}`);
    }

    if (moved) {
      return {
        className: ch.className,
        subject: ch.subject,
        originalSlot: ch.before.slot,
        newSlot: ch.after.slot,
        type: 'moved',
        text: `Notice (${ch.className}): ${ch.subject} moved from ${oldTime} to ${newTime} | ${details.join(' | ')}.`,
      };
    }

    return {
      className: ch.className,
      subject: ch.subject,
      originalSlot: ch.before.slot,
      newSlot: ch.after.slot,
      type: 'updated',
      text: `Notice (${ch.className}): ${ch.subject} (${oldTime}) updated — ${details.join(' | ')}.`,
    };
  });
}
