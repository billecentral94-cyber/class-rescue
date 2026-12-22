import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';

const timeSlotSchema = z.enum(['10-11', '11-12', '12-1']);
const strategySchema = z.enum([
  'balanced',
  'minimum_changes',
  'student_first',
  'faculty_first',
]);
const categorySchema = z.enum([
  'faculty_absence',
  'room_unavailability',
  'lab_failure',
]);

export const disruptRequestSchema = z.object({
  message: z.string().trim().min(1, 'Please enter a disruption message.').max(500),
  strategy: strategySchema.optional(),
});

export const applyRequestSchema = z.object({
  rawText: z.string().max(500).optional(),
  expectedVersion: z.number().int().min(1).optional(),
  strategy: strategySchema.optional(),
  acknowledgeIncomplete: z.boolean().optional(),
  disruption: z.object({
    id: z.string().min(1),
    rawText: z.string().min(1),
    resourceId: z.string().min(1),
    resourceName: z.string().min(1),
    resourceType: z.enum(['teacher', 'room']),
    affectedSlots: z.array(timeSlotSchema).min(1),
    scopeDescription: z.string(),
    createdAt: z.string(),
    parserSource: z.enum(['gemini', 'groq', 'deterministic']),
  }),
});

export const rollbackSchema = z.object({
  targetVersion: z.number().int().min(1),
});

export const chaosSimulateSchema = z.object({
  mode: z.enum(['manual', 'random']),
  name: z.string().max(120).optional(),
  strategy: strategySchema.optional(),
  useBaseTimetable: z.boolean().optional(),
  events: z
    .array(
      z.object({
        resourceId: z.string().min(1),
        affectedSlots: z.array(timeSlotSchema).min(1),
      })
    )
    .max(10)
    .optional(),
  seed: z.number().int().min(0).max(99999999).optional(),
  severity: z.number().int().min(1).max(6).optional(),
  categories: z.array(categorySchema).optional(),
});

export const chaosBatchSchema = z.object({
  name: z.string().max(120).optional(),
  seed: z.number().int().min(0).max(99999999).default(42),
  count: z.number().int().min(1).max(60).default(12),
  minSeverity: z.number().int().min(1).max(5).default(1),
  maxSeverity: z.number().int().min(1).max(5).default(3),
  categories: z
    .array(categorySchema)
    .default(['faculty_absence', 'room_unavailability', 'lab_failure']),
  strategy: strategySchema.default('balanced'),
  useBaseTimetable: z.boolean().default(true),
});

export const adversarialSchema = z.object({
  maxCombinationSize: z.number().int().min(1).max(3).default(2),
  maxEvaluations: z.number().int().min(5).max(160).default(120),
  strategy: strategySchema.default('balanced'),
});

export const optimizerSchema = z.object({
  weights: z
    .object({
      alpha: z.number().min(0).max(10).default(1),
      beta: z.number().min(0).max(10).default(0.6),
      gamma: z.number().min(0).max(10).default(0.25),
    })
    .optional(),
  testScenarioCount: z.number().int().min(4).max(30).default(12),
  seed: z.number().int().min(0).max(99999999).default(42),
  disruptionMessage: z.string().max(500).optional(),
});

export const nlScenarioSchema = z.object({
  message: z.string().trim().min(1).max(600),
});

export const explainSchema = z.object({
  kind: z.enum(['simulation', 'coordinator_report']),
  resultId: z.string().optional(),
  thresholdPct: z.number().min(1).max(100).optional(),
});

export const addResourceSchema = z.object({
  name: z.string().trim().min(1, 'Resource name is required.').max(60),
  type: z.enum(['teacher', 'room']),
  roomKind: z.enum(['classroom', 'lab']).optional(),
  preferredSubjects: z.array(z.string().trim().min(1).max(60)).optional(),
});

export const toggleAvailabilitySchema = z.object({
  resourceId: z.string().min(1),
  slot: timeSlotSchema,
  free: z.boolean(),
});

export const addTimetableEntrySchema = z.object({
  slot: timeSlotSchema,
  className: z.string().trim().min(1, 'Class name is required.').max(40),
  subject: z.string().trim().min(1, 'Subject is required.').max(60),
  teacherId: z.string().min(1),
  roomId: z.string().min(1),
  requiresLab: z.boolean().default(false),
});

/**
 * Sliding-window in-memory rate limiter (per IP).
 */
export function createRateLimiter(maxRequests = 120, windowMs = 60_000) {
  const hits = new Map<string, number[]>();

  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip || 'local';
    const now = Date.now();
    const prev = (hits.get(key) ?? []).filter((ts) => now - ts < windowMs);
    if (prev.length >= maxRequests) {
      res.status(429).json({
        error: 'Rate limit exceeded. Please wait a moment and try again.',
      });
      return;
    }
    prev.push(now);
    hits.set(key, prev);
    next();
  };
}

/**
 * Optional server-side authorization guard for mutating endpoints.
 * When ADMIN_API_TOKEN is configured in production, requires matching Bearer token.
 * When unset (local demo / competition preview), allows open access transparently.
 */
export function optionalAdminAuth(req: Request, res: Response, next: NextFunction) {
  const token = process.env.ADMIN_API_TOKEN?.trim();
  if (!token) {
    next();
    return;
  }
  const header = req.headers.authorization || '';
  if (header === `Bearer ${token}`) {
    next();
    return;
  }
  res.status(401).json({ error: 'Unauthorized: valid coordinator Bearer token required.' });
}
