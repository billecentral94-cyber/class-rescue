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

export type RecoveryStrategy =
  | 'balanced'
  | 'minimum_changes'
  | 'student_first'
  | 'faculty_first';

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
  strategy?: RecoveryStrategy;
  /** True only when hard validation passed. Note: partial/no_solution explicitly requires coordinator acknowledgement. */
  canApply: boolean;
  /** True when at least one affected session remains unresolved. */
  isIncomplete?: boolean;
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
  strategy?: RecoveryStrategy;
  snapshot?: TimetableEntry[];
  activeDisruptionsSnapshot?: Disruption[];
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

// ==========================================================
// ClassRescue X — Chaos Simulator, Analytics, Radar, Optimizer
// ==========================================================

export type ChaosCategory = 'faculty_absence' | 'room_unavailability' | 'lab_failure';

export interface ScenarioEvent {
  resourceId: string;
  resourceName: string;
  resourceType: ResourceType;
  affectedSlots: TimeSlot[];
  category: ChaosCategory;
  label: string;
}

export interface ChaosScenario {
  id: string;
  name: string;
  description: string;
  source: 'manual' | 'random' | 'adversarial' | 'ai_nl';
  seed?: number;
  baselineVersion: number;
  severity: number;
  events: ScenarioEvent[];
  config: Record<string, unknown>;
  createdAt: string;
}

export type SimulationOutcome =
  | 'full_recovery'
  | 'partial_recovery'
  | 'unrecoverable'
  | 'no_impact';

export interface SimulationResult {
  id: string;
  runId: string;
  scenarioId: string;
  scenarioName: string;
  severity: number;
  seed?: number;
  events: ScenarioEvent[];
  outcome: SimulationOutcome;
  validationPassed: boolean;
  affectedSessions: number;
  recoveredSessions: number;
  unresolvedSessions: number;
  recoveryCost: number;
  timetableChanges: number;
  executionMs: number;
  strategy: RecoveryStrategy;
  changes: ChangeProposal[];
  unresolvableDetails: UnresolvableDetail[];
  notices: Notice[];
  summary: string;
  createdAt: string;
}

export type SimulationJobStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type SimulationJobKind = 'single' | 'batch' | 'adversarial' | 'optimizer';

export interface SimulationJob {
  id: string;
  name: string;
  kind: SimulationJobKind;
  status: SimulationJobStatus;
  seed?: number;
  baselineVersion: number;
  strategy: RecoveryStrategy;
  totalScenarios: number;
  completedScenarios: number;
  config: Record<string, unknown>;
  summary?: Record<string, unknown>;
  errorMessage?: string;
  startedAt?: string;
  completedAt?: string;
  createdAt: string;
}

export interface AdversarialFinding {
  rank: number;
  scenario: ChaosScenario;
  result: SimulationResult;
  proofStatus: 'proven_minimal' | 'bounded_heuristic';
  explanation: string;
}

export interface AdversarialReport {
  runId: string;
  searchLimits: {
    maxCombinationSize: number;
    evaluatedCombinations: number;
    totalPossibleInScope: number;
    exhaustive: boolean;
  };
  minimalInfeasible: AdversarialFinding[];
  worstCaseCost: AdversarialFinding[];
  vulnerableResources: {
    resourceId: string;
    resourceName: string;
    resourceType: ResourceType;
    failureAppearances: number;
    totalAppearances: number;
    failureRatePct: number;
  }[];
  summary: string;
  createdAt: string;
}

export interface BreakingPointStep {
  severity: number;
  scenariosTested: number;
  feasibilityRatePct: number;
  sessionRecoveryRatePct: number;
  avgRecoveryCost: number;
  breachesThreshold: boolean;
}

export interface ResilienceAnalytics {
  totalRuns: number;
  totalScenariosEvaluated: number;
  sessionRecoveryRatePct: number;
  wholeScenarioFeasibilityRatePct: number;
  partialRecoveryRatePct: number;
  unrecoverableRatePct: number;
  noImpactRatePct: number;
  avgRecoveryCost: number;
  worstCaseRecoveryCost: number;
  avgTimetableChanges: number;
  avgExecutionMs: number;
  thresholdPct: number;
  breakingPointSeverity: number | null;
  breakingPointCurve: BreakingPointStep[];
  outcomeDistribution: {
    full_recovery: number;
    partial_recovery: number;
    unrecoverable: number;
    no_impact: number;
  };
  bottleneckResources: {
    resourceId: string;
    resourceName: string;
    resourceType: ResourceType;
    roomKind?: RoomKind;
    scenariosAppeared: number;
    failedScenarios: number;
    failureFrequencyPct: number;
    avgCostWhenInvolved: number;
  }[];
  hardestScenarios: SimulationResult[];
  costTrend: {
    index: number;
    scenarioName: string;
    recoveryCost: number;
    outcome: SimulationOutcome;
    severity: number;
  }[];
}

export interface RadarNode {
  id: string;
  label: string;
  kind: 'teacher' | 'room' | 'lab' | 'class' | 'subject' | 'slot';
  dependencyCount: number;
  riskScore: number;
  isSpof: boolean;
}

export interface RadarEdge {
  source: string;
  target: string;
  relation: 'teaches' | 'uses_room' | 'scheduled_at' | 'attends' | 'free_at';
  entryId?: string;
}

export interface ResourceRiskDetail {
  resourceId: string;
  resourceName: string;
  resourceType: ResourceType;
  roomKind?: RoomKind;
  scheduledSessions: number;
  freeSlots: number;
  spareAlternativesAtUsedSlots: number;
  isSinglePointOfFailure: boolean;
  structuralScore: number;
  simulationScore: number | null;
  simulationSamples: number;
  failureRatePct: number | null;
  finalRiskScore: number;
  impactedClasses: string[];
  impactedSubjects: string[];
  formulaBreakdown: string;
}

export interface ImpactRadarReport {
  nodes: RadarNode[];
  edges: RadarEdge[];
  resourceRisks: ResourceRiskDetail[];
  spofResources: string[];
  totalSimulationSamples: number;
  formulaDocumented: string;
}

export interface StudentExperienceMetrics {
  unexpectedFreePeriods: number;
  maxConsecutiveLectures: number;
  roomChangesPerClass: Record<string, number>;
  totalRoomChanges: number;
  earlyLateSessions: number;
  changesPerClass: Record<string, number>;
  totalInconvenienceD: number;
}

export interface ObjectiveWeights {
  alpha: number; // Inconvenience D(T)
  beta: number;  // ExpectedRecoveryCost(T)
  gamma: number; // WorstCaseRecoveryCost(T)
}

export interface OptimizerCandidate {
  id: string;
  strategy: RecoveryStrategy;
  label: string;
  timetable: TimetableEntry[];
  validation: ValidationResult;
  changes: ChangeProposal[];
  studentMetrics: StudentExperienceMetrics;
  inconvenienceD: number;
  expectedRecoveryCost: number;
  worstCaseRecoveryCost: number;
  objectiveJ: number;
  feasibilityRatePct: number;
  optimalityNote: string;
  explanation: string;
}

export interface OptimizerReport {
  weights: ObjectiveWeights;
  formula: string;
  testedScenarioCount: number;
  candidates: OptimizerCandidate[];
  bestStrategy: RecoveryStrategy;
  tradeOffSummary: string;
  unrecoverableInBaseline: boolean;
}

export interface ChaosStore {
  scenarios: ChaosScenario[];
  jobs: SimulationJob[];
  results: SimulationResult[];
  adversarialReports: AdversarialReport[];
  optimizerRuns: {
    id: string;
    timestamp: string;
    report: OptimizerReport;
  }[];
}
