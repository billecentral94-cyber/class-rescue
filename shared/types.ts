export type TimeSlot = '10-11' | '11-12' | '12-1';

export const ORDERED_SLOTS: TimeSlot[] = ['10-11', '11-12', '12-1'];

export const SLOT_LABELS: Record<TimeSlot, string> = {
  '10-11': '10:00–11:00',
  '11-12': '11:00–12:00',
  '12-1': '12:00–13:00',
};

export const SLOT_SHORT_LABELS: Record<TimeSlot, string> = {
  '10-11': '10–11',
  '11-12': '11–12',
  '12-1': '12–1',
};

export const SLOT_START_HOUR: Record<TimeSlot, number> = {
  '10-11': 10,
  '11-12': 11,
  '12-1': 12,
};

export const SLOT_END_HOUR: Record<TimeSlot, number> = {
  '10-11': 11,
  '11-12': 12,
  '12-1': 13,
};

export type ResourceType = 'teacher' | 'room';
export type RoomKind = 'classroom' | 'lab';

export interface Resource {
  id: string;
  name: string;
  aliases: string[];
  type: ResourceType;
  roomKind?: RoomKind;
  /** Optional soft preference only — never blocks a valid swap when omitted. */
  preferredSubjects?: string[];
}

export interface AvailabilityEntry {
  resourceId: string;
  slot: TimeSlot;
}

export type EntryStatus = 'unchanged' | 'modified' | 'repaired' | 'unresolvable';

export interface TimetableEntry {
  id: string;
  slot: TimeSlot;
  className: string;
  subject: string;
  teacherId: string;
  roomId: string;
  requiresLab: boolean;
  originalSlot: TimeSlot;
  originalTeacherId: string;
  originalRoomId: string;
  status: EntryStatus;
  changeReason?: string;
  lastModifiedByDisruptionId?: string;
}

export type ParserSource = 'gemini' | 'groq' | 'deterministic';

export interface ParsedDisruptionInput {
  understood: boolean;
  resourceId?: string;
  resourceName?: string;
  resourceType?: ResourceType;
  affectedSlots?: TimeSlot[];
  scopeDescription?: string;
  clarificationQuestion?: string;
  parserSource: ParserSource;
}

export interface Disruption {
  id: string;
  rawText: string;
  resourceId: string;
  resourceName: string;
  resourceType: ResourceType;
  affectedSlots: TimeSlot[];
  scopeDescription: string;
  createdAt: string;
  parserSource: ParserSource;
}

export type ChangeKind =
  | 'teacher_swap'
  | 'room_swap'
  | 'teacher_and_room_swap'
  | 'time_shift'
  | 'repair'
  | 'unresolvable';

export interface EntryAssignment {
  slot: TimeSlot;
  teacherId: string;
  roomId: string;
}

export interface ChangeProposal {
  entryId: string;
  className: string;
  subject: string;
  before: EntryAssignment;
  after: EntryAssignment | null;
  kind: ChangeKind;
  reason: string;
  wasPriorFixBroken?: boolean;
  priorFixBrokenNote?: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  checkedRules: string[];
}

export interface Notice {
  className: string;
  subject: string;
  originalSlot: TimeSlot;
  newSlot: TimeSlot | null;
  type: 'updated' | 'moved' | 'unresolvable';
  text: string;
}

export interface UnresolvableDetail {
  entryId: string;
  className: string;
  subject: string;
  slot: TimeSlot;
  reason: string;
  suggestions: string[];
}

export type AnalysisStatus =
  | 'needs_clarification'
  | 'no_impact'
  | 'proposed'
  | 'partial'
  | 'no_solution';

export interface AnalysisResponse {
  status: AnalysisStatus;
  rawText: string;
  clarificationQuestion?: string;
  disruption?: Disruption;
  affectedEntries: TimetableEntry[];
  brokenPriorFixes: string[];
  changes: ChangeProposal[];
  proposedTimetable: TimetableEntry[];
  validation: ValidationResult;
  disruptionScore: number;
  notices: Notice[];
  summary: string;
  parserSource: ParserSource;
  unresolvableDetails: UnresolvableDetail[];
  /** Signed/unique token or copy of proposal ready to commit */
  canApply: boolean;
}

export interface ChangeLogEntry {
  id: string;
  version: number;
  timestamp: string;
  rawText: string;
  disruption: Disruption;
  summary: string;
  disruptionScore: number;
  changes: ChangeProposal[];
  notices: Notice[];
  brokenPriorFixes: string[];
  status: AnalysisStatus;
}

export interface AppState {
  version: number;
  slots: TimeSlot[];
  resources: Resource[];
  freeAvailability: AvailabilityEntry[];
  baseTimetable: TimetableEntry[];
  currentTimetable: TimetableEntry[];
  activeDisruptions: Disruption[];
  history: ChangeLogEntry[];
  updatedAt: string;
}
