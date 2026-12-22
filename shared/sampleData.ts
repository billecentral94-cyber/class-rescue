import { AppState, AvailabilityEntry, ORDERED_SLOTS, Resource, TimetableEntry } from './types.js';

export const SAMPLE_RESOURCES: Resource[] = [
  {
    id: 'patil',
    name: 'Patil',
    aliases: ['patil', 'patil sir', 'prof patil', 'prof. patil', 'mr patil', 'mr. patil'],
    type: 'teacher',
    preferredSubjects: ['DSA'],
  },
  {
    id: 'kulkarni',
    name: 'Kulkarni',
    aliases: ['kulkarni', 'kulkarni sir', 'kulkarni madam', 'kulkarni maam', 'prof kulkarni', 'prof. kulkarni'],
    type: 'teacher',
    preferredSubjects: ['DBMS Lab'],
  },
  {
    id: 'joshi',
    name: 'Joshi',
    aliases: ['joshi', 'joshi sir', 'joshi madam', 'prof joshi', 'prof. joshi'],
    type: 'teacher',
    preferredSubjects: ['Maths'],
  },
  {
    id: 'deshmukh',
    name: 'Deshmukh',
    aliases: ['deshmukh', 'deshmukh sir', 'deshmukh madam', 'prof deshmukh', 'prof. deshmukh'],
    type: 'teacher',
    preferredSubjects: [],
  },
  {
    id: 'room-301',
    name: '301',
    aliases: ['301', 'room 301', 'class 301', 'classroom 301'],
    type: 'room',
    roomKind: 'classroom',
  },
  {
    id: 'room-302',
    name: '302',
    aliases: ['302', 'room 302', 'class 302', 'classroom 302'],
    type: 'room',
    roomKind: 'classroom',
  },
  {
    id: 'room-303',
    name: '303',
    aliases: ['303', 'room 303', 'class 303', 'classroom 303'],
    type: 'room',
    roomKind: 'classroom',
  },
  {
    id: 'lab-1',
    name: 'Lab 1',
    aliases: ['lab 1', 'lab1', 'lab-1', 'computer lab 1'],
    type: 'room',
    roomKind: 'lab',
  },
  {
    id: 'lab-2',
    name: 'Lab 2',
    aliases: ['lab 2', 'lab2', 'lab-2', 'computer lab 2'],
    type: 'room',
    roomKind: 'lab',
  },
];

/**
 * Exact availability table from AIgnite 2026 Problem Statement (Page 3).
 * Rule: A teacher or room is free ONLY during the periods listed here.
 */
export const SAMPLE_AVAILABILITY: AvailabilityEntry[] = [
  // Joshi: 10–12
  { resourceId: 'joshi', slot: '10-11' },
  { resourceId: 'joshi', slot: '11-12' },
  // Deshmukh: 11–1
  { resourceId: 'deshmukh', slot: '11-12' },
  { resourceId: 'deshmukh', slot: '12-1' },
  // Kulkarni: 12–1
  { resourceId: 'kulkarni', slot: '12-1' },
  // Room 303: 10–1
  { resourceId: 'room-303', slot: '10-11' },
  { resourceId: 'room-303', slot: '11-12' },
  { resourceId: 'room-303', slot: '12-1' },
  // Lab 1: 12–1
  { resourceId: 'lab-1', slot: '12-1' },
];

/**
 * Exact timetable from AIgnite 2026 Problem Statement (Page 3).
 */
export const SAMPLE_TIMETABLE: TimetableEntry[] = [
  {
    id: 'tt-1',
    slot: '10-11',
    className: 'SY-A',
    subject: 'DSA',
    teacherId: 'patil',
    roomId: 'room-301',
    requiresLab: false,
    originalSlot: '10-11',
    originalTeacherId: 'patil',
    originalRoomId: 'room-301',
    status: 'unchanged',
  },
  {
    id: 'tt-2',
    slot: '11-12',
    className: 'SY-A',
    subject: 'DBMS Lab',
    teacherId: 'kulkarni',
    roomId: 'lab-2',
    requiresLab: true,
    originalSlot: '11-12',
    originalTeacherId: 'kulkarni',
    originalRoomId: 'lab-2',
    status: 'unchanged',
  },
  {
    id: 'tt-3',
    slot: '11-12',
    className: 'SY-B',
    subject: 'DSA',
    teacherId: 'patil',
    roomId: 'room-302',
    requiresLab: false,
    originalSlot: '11-12',
    originalTeacherId: 'patil',
    originalRoomId: 'room-302',
    status: 'unchanged',
  },
  {
    id: 'tt-4',
    slot: '12-1',
    className: 'SY-B',
    subject: 'Maths',
    teacherId: 'joshi',
    roomId: 'room-302',
    requiresLab: false,
    originalSlot: '12-1',
    originalTeacherId: 'joshi',
    originalRoomId: 'room-302',
    status: 'unchanged',
  },
];

export function createInitialState(): AppState {
  return {
    version: 1,
    slots: [...ORDERED_SLOTS],
    resources: SAMPLE_RESOURCES.map((r) => ({ ...r, aliases: [...r.aliases], preferredSubjects: r.preferredSubjects ? [...r.preferredSubjects] : undefined })),
    freeAvailability: SAMPLE_AVAILABILITY.map((a) => ({ ...a })),
    baseTimetable: SAMPLE_TIMETABLE.map((t) => ({ ...t })),
    currentTimetable: SAMPLE_TIMETABLE.map((t) => ({ ...t })),
    activeDisruptions: [],
    history: [],
    updatedAt: new Date().toISOString(),
  };
}
