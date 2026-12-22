import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { ChangeLogEntry, Disruption } from '../shared/types.js';
import {
  explainSimulationResult,
  generateCoordinatorReport,
  parseNaturalLanguageScenario,
} from './engine/ai.js';
import { computeResilienceAnalytics } from './engine/analytics.js';
import {
  buildManualScenario,
  generateRandomScenario,
  runAdversarialStressTest,
  runScenarioSimulation,
} from './engine/chaos.js';
import { evaluateStrategies } from './engine/optimizer.js';
import { parseDisruptionMessage } from './engine/parser.js';
import { buildImpactRadar } from './engine/radar.js';
import { STRATEGY_WEIGHTS, solveDisruption } from './engine/solver.js';
import { validateTimetable } from './engine/validator.js';
import { cancelBatchJob, createAndStartBatchJob, recoverStaleJobs } from './jobs.js';
import {
  addResourceSchema,
  addTimetableEntrySchema,
  adversarialSchema,
  applyRequestSchema,
  chaosBatchSchema,
  chaosSimulateSchema,
  createRateLimiter,
  disruptRequestSchema,
  explainSchema,
  nlScenarioSchema,
  optionalAdminAuth,
  optimizerSchema,
  rollbackSchema,
  toggleAvailabilitySchema,
} from './security.js';
import { StateRepository, createStateRepository } from './storage.js';

const app = express();
const PORT = Number(process.env.PORT || 3001);

app.use(cors());
app.use(express.json({ limit: '512kb' }));
app.use('/api', createRateLimiter(180, 60_000));

let repo: StateRepository;
let applyInFlight = false;

app.get('/api/health', async (_req, res) => {
  res.json({
    ok: true,
    product: 'ClassRescue X',
    storage: repo.mode,
    authRequired: Boolean(process.env.ADMIN_API_TOKEN?.trim()),
    supabaseConfigured: Boolean(
      process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    ),
    aiProviders: {
      gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
      groq: Boolean(process.env.GROQ_API_KEY?.trim()),
      deterministicFallback: true,
    },
    limits: {
      maxBatchScenarios: 60,
      maxAdversarialEvaluations: 160,
      rateLimitPerMinute: 180,
    },
  });
});

app.get('/api/state', async (_req, res) => {
  try {
    const state = await repo.load();
    const validation = validateTimetable(
      state.currentTimetable,
      state.resources,
      state.freeAvailability,
      state.activeDisruptions
    );
    res.json({ state, validation, strategies: STRATEGY_WEIGHTS });
  } catch (err) {
    console.error('Error loading state:', err);
    res.status(500).json({ error: 'Failed to load timetable state.' });
  }
});

app.post('/api/disrupt', async (req, res) => {
  try {
    const parsedBody = disruptRequestSchema.safeParse(req.body);
    if (!parsedBody.success) {
      res.status(400).json({ error: parsedBody.error.issues[0]?.message || 'Invalid request.' });
      return;
    }

    const { message: rawText, strategy = 'balanced' } = parsedBody.data;
    const state = await repo.load();
    const parsed = await parseDisruptionMessage(rawText, state.resources);

    if (!parsed.understood || !parsed.resourceId || !parsed.affectedSlots || !parsed.resourceType) {
      res.json({
        status: 'needs_clarification',
        rawText,
        clarificationQuestion:
          parsed.clarificationQuestion ||
          'Please clarify who or what is unavailable and from what time.',
        affectedEntries: [],
        brokenPriorFixes: [],
        changes: [],
        proposedTimetable: state.currentTimetable,
        validation: validateTimetable(
          state.currentTimetable,
          state.resources,
          state.freeAvailability,
          state.activeDisruptions
        ),
        disruptionScore: 0,
        notices: [],
        summary: 'More detail needed before modifying the timetable.',
        parserSource: parsed.parserSource,
        unresolvableDetails: [],
        strategy,
        canApply: false,
        isIncomplete: false,
      });
      return;
    }

    const disruption: Disruption = {
      id: `dis-${crypto.randomUUID().slice(0, 8)}`,
      rawText,
      resourceId: parsed.resourceId,
      resourceName: parsed.resourceName || parsed.resourceId,
      resourceType: parsed.resourceType,
      affectedSlots: parsed.affectedSlots,
      scopeDescription: parsed.scopeDescription || parsed.affectedSlots.join(', '),
      createdAt: new Date().toISOString(),
      parserSource: parsed.parserSource,
    };

    const analysis = solveDisruption(
      state.currentTimetable,
      state.activeDisruptions,
      disruption,
      state.resources,
      state.freeAvailability,
      strategy
    );

    res.json(analysis);
  } catch (err) {
    console.error('Error analyzing disruption:', err);
    res.status(500).json({ error: 'Failed to analyze disruption. Please try again.' });
  }
});

app.post('/api/apply', optionalAdminAuth, async (req, res) => {
  if (applyInFlight) {
    res.status(409).json({ error: 'Another timetable update is currently in progress. Retry.' });
    return;
  }

  applyInFlight = true;
  try {
    const parsedBody = applyRequestSchema.safeParse(req.body);
    if (!parsedBody.success) {
      res.status(400).json({ error: parsedBody.error.issues[0]?.message || 'Invalid apply payload.' });
      return;
    }

    const { rawText, disruption, expectedVersion, strategy = 'balanced' } = parsedBody.data;
    const state = await repo.load();

    if (expectedVersion !== undefined && expectedVersion !== state.version) {
      res.status(409).json({
        error: `Timetable changed (version ${state.version} vs ${expectedVersion}). Please re-analyze against the latest timetable.`,
      });
      return;
    }

    // Re-run deterministic solver & independent validator server-side before committing!
    const freshAnalysis = solveDisruption(
      state.currentTimetable,
      state.activeDisruptions,
      { ...disruption, rawText: rawText || disruption.rawText },
      state.resources,
      state.freeAvailability,
      strategy
    );

    if (!freshAnalysis.validation.valid) {
      res.status(422).json({
        error: 'Validation failed — refusing to commit an invalid timetable.',
        validation: freshAnalysis.validation,
      });
      return;
    }

    state.version += 1;
    state.currentTimetable = freshAnalysis.proposedTimetable;
    state.activeDisruptions.push(freshAnalysis.disruption!);

    const logEntry: ChangeLogEntry = {
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      version: state.version,
      timestamp: new Date().toISOString(),
      rawText: freshAnalysis.rawText,
      disruption: freshAnalysis.disruption!,
      summary: freshAnalysis.summary,
      disruptionScore: freshAnalysis.disruptionScore,
      changes: freshAnalysis.changes,
      notices: freshAnalysis.notices,
      brokenPriorFixes: freshAnalysis.brokenPriorFixes,
      status: freshAnalysis.status,
      strategy,
      snapshot: freshAnalysis.proposedTimetable.map((e) => ({ ...e })),
      activeDisruptionsSnapshot: state.activeDisruptions.map((d) => ({ ...d })),
    };
    state.history.unshift(logEntry);

    await repo.save(state);

    res.json({
      state,
      applied: freshAnalysis,
      validation: freshAnalysis.validation,
    });
  } catch (err) {
    console.error('Error applying disruption:', err);
    res.status(500).json({ error: 'Failed to commit timetable update.' });
  } finally {
    applyInFlight = false;
  }
});

app.post('/api/rollback', optionalAdminAuth, async (req, res) => {
  try {
    const parsed = rollbackSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid rollback version.' });
      return;
    }
    const { targetVersion } = parsed.data;
    const state = await repo.load();

    if (targetVersion === 1) {
      const reset = await repo.reset();
      const validation = validateTimetable(
        reset.currentTimetable,
        reset.resources,
        reset.freeAvailability,
        reset.activeDisruptions
      );
      res.json({ state: reset, validation });
      return;
    }

    const entry = state.history.find((h) => h.version === targetVersion && h.snapshot);
    if (!entry || !entry.snapshot) {
      res.status(404).json({ error: `Snapshot for version v${targetVersion} not found.` });
      return;
    }

    const restoredDisruptions = entry.activeDisruptionsSnapshot ?? [];
    const validation = validateTimetable(
      entry.snapshot,
      state.resources,
      state.freeAvailability,
      restoredDisruptions
    );
    if (!validation.valid) {
      res.status(422).json({ error: 'Snapshot failed validation.', validation });
      return;
    }

    state.version += 1;
    state.currentTimetable = entry.snapshot.map((e) => ({ ...e }));
    state.activeDisruptions = restoredDisruptions.map((d) => ({ ...d }));
    state.history.unshift({
      id: `log-${crypto.randomUUID().slice(0, 8)}`,
      version: state.version,
      timestamp: new Date().toISOString(),
      rawText: `Rollback to v${targetVersion}`,
      disruption: entry.disruption,
      summary: `Rolled back timetable state to v${targetVersion}.`,
      disruptionScore: entry.disruptionScore,
      changes: [],
      notices: [],
      brokenPriorFixes: [],
      status: 'proposed',
      snapshot: state.currentTimetable.map((e) => ({ ...e })),
      activeDisruptionsSnapshot: state.activeDisruptions.map((d) => ({ ...d })),
    });

    await repo.save(state);
    res.json({ state, validation });
  } catch (err) {
    console.error('Rollback error:', err);
    res.status(500).json({ error: 'Failed to roll back timetable.' });
  }
});

app.post('/api/reset', optionalAdminAuth, async (_req, res) => {
  try {
    const state = await repo.reset();
    const validation = validateTimetable(
      state.currentTimetable,
      state.resources,
      state.freeAvailability,
      state.activeDisruptions
    );
    res.json({ state, validation });
  } catch (err) {
    console.error('Reset error:', err);
    res.status(500).json({ error: 'Failed to reset timetable.' });
  }
});

// ==========================================================
// Timetable, Resource & Availability Management (CRUD)
// ==========================================================

app.post('/api/resources', optionalAdminAuth, async (req, res) => {
  try {
    const parsed = addResourceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid resource data.' });
      return;
    }
    const { name, type, roomKind, preferredSubjects = [] } = parsed.data;
    if (type === 'room' && !roomKind) {
      res.status(400).json({ error: 'Specify classroom or lab for a room resource.' });
      return;
    }
    const state = await repo.load();
    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const id = type === 'room' && !slug.startsWith('room-') && !slug.startsWith('lab-')
      ? `${roomKind}-${slug}`
      : slug || `res-${crypto.randomUUID().slice(0, 6)}`;

    if (state.resources.some((r) => r.id === id || r.name.toLowerCase() === name.toLowerCase())) {
      res.status(409).json({ error: `Resource "${name}" already exists.` });
      return;
    }

    const aliases = [name.toLowerCase()];
    if (type === 'teacher') {
      aliases.push(`${name.toLowerCase()} sir`, `${name.toLowerCase()} madam`, `prof ${name.toLowerCase()}`);
    } else if (roomKind === 'classroom') {
      aliases.push(`room ${name.toLowerCase()}`);
    }

    state.resources.push({
      id,
      name,
      aliases,
      type,
      ...(type === 'room' ? { roomKind } : { preferredSubjects }),
    });
    await repo.save(state);
    const validation = validateTimetable(
      state.currentTimetable,
      state.resources,
      state.freeAvailability,
      state.activeDisruptions
    );
    res.status(201).json({ state, validation });
  } catch (err) {
    console.error('Add resource error:', err);
    res.status(500).json({ error: 'Failed to add resource.' });
  }
});

app.delete('/api/resources/:id', optionalAdminAuth, async (req, res) => {
  try {
    const id = req.params.id;
    const state = await repo.load();
    const idx = state.resources.findIndex((r) => r.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Resource not found.' });
      return;
    }
    const assigned = state.currentTimetable.find(
      (e) => e.teacherId === id || e.roomId === id
    );
    if (assigned) {
      res.status(409).json({
        error: `Cannot remove "${state.resources[idx].name}" while assigned to ${assigned.className} ${assigned.subject}.`,
      });
      return;
    }
    state.resources.splice(idx, 1);
    state.freeAvailability = state.freeAvailability.filter((a) => a.resourceId !== id);
    state.activeDisruptions = state.activeDisruptions.filter((d) => d.resourceId !== id);
    await repo.save(state);
    const validation = validateTimetable(
      state.currentTimetable,
      state.resources,
      state.freeAvailability,
      state.activeDisruptions
    );
    res.json({ state, validation });
  } catch (err) {
    console.error('Delete resource error:', err);
    res.status(500).json({ error: 'Failed to delete resource.' });
  }
});

app.put('/api/availability', optionalAdminAuth, async (req, res) => {
  try {
    const parsed = toggleAvailabilitySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid availability update.' });
      return;
    }
    const { resourceId, slot, free } = parsed.data;
    const state = await repo.load();
    if (!state.resources.some((r) => r.id === resourceId)) {
      res.status(404).json({ error: 'Resource not found.' });
      return;
    }
    const exists = state.freeAvailability.some(
      (a) => a.resourceId === resourceId && a.slot === slot
    );
    if (free && !exists) {
      state.freeAvailability.push({ resourceId, slot });
    } else if (!free && exists) {
      state.freeAvailability = state.freeAvailability.filter(
        (a) => !(a.resourceId === resourceId && a.slot === slot)
      );
    }
    await repo.save(state);
    const validation = validateTimetable(
      state.currentTimetable,
      state.resources,
      state.freeAvailability,
      state.activeDisruptions
    );
    res.json({ state, validation });
  } catch (err) {
    console.error('Availability update error:', err);
    res.status(500).json({ error: 'Failed to update availability.' });
  }
});

app.post('/api/timetable', optionalAdminAuth, async (req, res) => {
  try {
    const parsed = addTimetableEntrySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid lecture entry.' });
      return;
    }
    const { slot, className, subject, teacherId, roomId, requiresLab } = parsed.data;
    const state = await repo.load();
    const newEntry = {
      id: `tt-${crypto.randomUUID().slice(0, 6)}`,
      slot,
      className,
      subject,
      teacherId,
      roomId,
      requiresLab,
      originalSlot: slot,
      originalTeacherId: teacherId,
      originalRoomId: roomId,
      status: 'unchanged' as const,
    };

    const nextTimetable = [...state.currentTimetable, newEntry];
    const validation = validateTimetable(
      nextTimetable,
      state.resources,
      state.freeAvailability,
      state.activeDisruptions
    );
    if (!validation.valid) {
      res.status(422).json({
        error: validation.errors[0] || 'Entry violates scheduling constraints.',
        validation,
      });
      return;
    }

    state.currentTimetable = nextTimetable;
    state.baseTimetable = [...state.baseTimetable, { ...newEntry }];
    await repo.save(state);
    res.status(201).json({ state, validation });
  } catch (err) {
    console.error('Add timetable entry error:', err);
    res.status(500).json({ error: 'Failed to add lecture entry.' });
  }
});

app.delete('/api/timetable/:id', optionalAdminAuth, async (req, res) => {
  try {
    const id = req.params.id;
    const state = await repo.load();
    const before = state.currentTimetable.length;
    state.currentTimetable = state.currentTimetable.filter((e) => e.id !== id);
    state.baseTimetable = state.baseTimetable.filter((e) => e.id !== id);
    if (state.currentTimetable.length === before) {
      res.status(404).json({ error: 'Timetable entry not found.' });
      return;
    }
    await repo.save(state);
    const validation = validateTimetable(
      state.currentTimetable,
      state.resources,
      state.freeAvailability,
      state.activeDisruptions
    );
    res.json({ state, validation });
  } catch (err) {
    console.error('Delete timetable entry error:', err);
    res.status(500).json({ error: 'Failed to delete lecture entry.' });
  }
});

app.get('/api/timetable/export', async (_req, res) => {
  const state = await repo.load();
  res.setHeader('Content-Disposition', 'attachment; filename="classrescue-timetable.json"');
  res.json(state);
});

// ==========================================================
// ClassRescue X — Chaos Simulator, Analytics, Radar, Optimizer
// ==========================================================

app.get('/api/chaos/state', async (_req, res) => {
  try {
    const store = await repo.loadChaos();
    res.json(store);
  } catch (err) {
    console.error('Error loading chaos state:', err);
    res.status(500).json({ error: 'Failed to load simulation data.' });
  }
});

app.post('/api/chaos/parse-nl', async (req, res) => {
  try {
    const parsed = nlScenarioSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid scenario description.' });
      return;
    }
    const state = await repo.load();
    const result = await parseNaturalLanguageScenario(parsed.data.message, state);
    res.json(result);
  } catch (err) {
    console.error('NL scenario parse error:', err);
    res.status(500).json({ error: 'Failed to parse scenario.' });
  }
});

app.post('/api/chaos/simulate', async (req, res) => {
  try {
    const parsed = chaosSimulateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid scenario payload.' });
      return;
    }
    const data = parsed.data;
    const state = await repo.load();
    const strategy = data.strategy ?? 'balanced';

    const scenario =
      data.mode === 'manual'
        ? buildManualScenario(data.name || '', data.events ?? [], state)
        : generateRandomScenario(
            {
              seed: data.seed ?? 42,
              severity: data.severity ?? 2,
              categories: data.categories,
              allowFullDay: true,
            },
            state
          );

    const runId = `sim-${crypto.randomUUID().slice(0, 8)}`;
    const result = runScenarioSimulation(
      scenario,
      state,
      runId,
      strategy,
      data.useBaseTimetable ?? true
    );

    const store = await repo.loadChaos();
    store.scenarios.unshift(scenario);
    store.results.unshift(result);
    store.jobs.unshift({
      id: runId,
      name: scenario.name,
      kind: 'single',
      status: 'completed',
      seed: scenario.seed,
      baselineVersion: state.version,
      strategy,
      totalScenarios: 1,
      completedScenarios: 1,
      config: scenario.config,
      summary: { outcome: result.outcome, recoveryCost: result.recoveryCost },
      startedAt: result.createdAt,
      completedAt: result.createdAt,
      createdAt: result.createdAt,
    });
    await repo.saveChaos(store);

    res.json({ scenario, result });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to run simulation.',
    });
  }
});

app.post('/api/chaos/batch', async (req, res) => {
  try {
    const parsed = chaosBatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid batch config.' });
      return;
    }
    const state = await repo.load();
    const { job } = await createAndStartBatchJob(repo, state, parsed.data);
    res.status(202).json({ job });
  } catch (err) {
    console.error('Batch simulation error:', err);
    res.status(500).json({ error: 'Failed to launch batch simulation.' });
  }
});

app.post('/api/chaos/jobs/:id/cancel', async (req, res) => {
  try {
    const job = await cancelBatchJob(repo, req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Simulation job not found.' });
      return;
    }
    res.json({ job });
  } catch (err) {
    console.error('Cancel job error:', err);
    res.status(500).json({ error: 'Failed to cancel job.' });
  }
});

app.post('/api/chaos/adversarial', async (req, res) => {
  try {
    const parsed = adversarialSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid adversarial test parameters.' });
      return;
    }
    const state = await repo.load();
    const { report, scenarios, results } = runAdversarialStressTest(
      state,
      parsed.data.strategy,
      parsed.data.maxCombinationSize,
      parsed.data.maxEvaluations
    );

    const store = await repo.loadChaos();
    store.adversarialReports.unshift(report);
    store.scenarios.unshift(...scenarios.slice(0, 40));
    store.results.unshift(...results);
    store.jobs.unshift({
      id: report.runId,
      name: `Adversarial Search (k≤${report.searchLimits.maxCombinationSize})`,
      kind: 'adversarial',
      status: 'completed',
      baselineVersion: state.version,
      strategy: parsed.data.strategy,
      totalScenarios: report.searchLimits.evaluatedCombinations,
      completedScenarios: report.searchLimits.evaluatedCombinations,
      config: report.searchLimits,
      summary: {
        minimalInfeasibleCount: report.minimalInfeasible.length,
        exhaustive: report.searchLimits.exhaustive,
      },
      startedAt: report.createdAt,
      completedAt: report.createdAt,
      createdAt: report.createdAt,
    });
    await repo.saveChaos(store);

    res.json({ report });
  } catch (err) {
    console.error('Adversarial test error:', err);
    res.status(500).json({ error: 'Failed to run adversarial stress test.' });
  }
});

app.delete('/api/chaos/reset', optionalAdminAuth, async (_req, res) => {
  try {
    await repo.saveChaos({
      scenarios: [],
      jobs: [],
      results: [],
      adversarialReports: [],
      optimizerRuns: [],
    });
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Failed to clear simulation history.' });
  }
});

app.get('/api/analytics', async (req, res) => {
  try {
    const rawThreshold = Number(req.query.threshold);
    const threshold =
      Number.isFinite(rawThreshold) && rawThreshold >= 1 && rawThreshold <= 100
        ? rawThreshold
        : 80;
    const [state, store] = await Promise.all([repo.load(), repo.loadChaos()]);
    const analytics = computeResilienceAnalytics(store.results, state.resources, threshold);
    res.json(analytics);
  } catch (err) {
    console.error('Analytics error:', err);
    res.status(500).json({ error: 'Failed to compute analytics.' });
  }
});

app.get('/api/radar', async (_req, res) => {
  try {
    const [state, store] = await Promise.all([repo.load(), repo.loadChaos()]);
    const radar = buildImpactRadar(state, store.results);
    res.json(radar);
  } catch (err) {
    console.error('Radar error:', err);
    res.status(500).json({ error: 'Failed to build impact radar.' });
  }
});

app.post('/api/optimizer/evaluate', async (req, res) => {
  try {
    const parsed = optimizerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid optimizer parameters.' });
      return;
    }
    const data = parsed.data;
    const state = await repo.load();

    let targetDisruption: Disruption | undefined;
    if (data.disruptionMessage?.trim()) {
      const p = await parseDisruptionMessage(data.disruptionMessage, state.resources);
      if (p.understood && p.resourceId && p.affectedSlots && p.resourceType) {
        targetDisruption = {
          id: `opt-dis-${crypto.randomUUID().slice(0, 6)}`,
          rawText: data.disruptionMessage.trim(),
          resourceId: p.resourceId,
          resourceName: p.resourceName || p.resourceId,
          resourceType: p.resourceType,
          affectedSlots: p.affectedSlots,
          scopeDescription: p.scopeDescription || p.affectedSlots.join(', '),
          createdAt: new Date().toISOString(),
          parserSource: p.parserSource,
        };
      }
    }

    const report = evaluateStrategies(
      state,
      data.weights ?? { alpha: 1, beta: 0.6, gamma: 0.25 },
      data.testScenarioCount,
      data.seed,
      targetDisruption
    );

    const store = await repo.loadChaos();
    store.optimizerRuns.unshift({
      id: `opt-${crypto.randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
      report,
    });
    await repo.saveChaos(store);

    res.json(report);
  } catch (err) {
    console.error('Optimizer error:', err);
    res.status(500).json({ error: 'Failed to evaluate recovery strategies.' });
  }
});

app.post('/api/ai/explain', async (req, res) => {
  try {
    const parsed = explainSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid explanation request.' });
      return;
    }
    const [state, store] = await Promise.all([repo.load(), repo.loadChaos()]);

    if (parsed.data.kind === 'simulation') {
      const target = store.results.find((r) => r.id === parsed.data.resultId) ?? store.results[0];
      if (!target) {
        res.status(404).json({ error: 'No simulation result found to explain.' });
        return;
      }
      const explanation = await explainSimulationResult(target, state.resources);
      res.json(explanation);
      return;
    }

    const analytics = computeResilienceAnalytics(
      store.results,
      state.resources,
      parsed.data.thresholdPct ?? 80
    );
    const report = await generateCoordinatorReport(analytics, store.optimizerRuns[0]?.report);
    res.json(report);
  } catch (err) {
    console.error('AI explain error:', err);
    res.status(500).json({ error: 'Failed to generate explanation.' });
  }
});

// Serve built frontend bundle when running in production (single-host Render/Docker deploy)
const distDir = path.resolve(process.cwd(), 'dist');
if (process.env.NODE_ENV === 'production' && fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get(/^(?!\/api\/).*/, (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

async function start() {
  repo = await createStateRepository();
  await recoverStaleJobs(repo);
  app.listen(PORT, () => {
    console.log(`ClassRescue X API running on http://localhost:${PORT} (storage: ${repo.mode})`);
  });
}

start().catch((err) => {
  console.error('Failed to start ClassRescue X server:', err);
  process.exit(1);
});
