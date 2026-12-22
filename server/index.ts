import 'dotenv/config';
import crypto from 'node:crypto';
import cors from 'cors';
import express from 'express';
import { ChangeLogEntry, Disruption } from '../shared/types.js';
import { parseDisruptionMessage } from './engine/parser.js';
import { solveDisruption } from './engine/solver.js';
import { validateTimetable } from './engine/validator.js';
import { stateRepository } from './storage.js';

const app = express();
const PORT = Number(process.env.PORT || 3001);

app.use(cors());
app.use(express.json());

// Simple in-memory mutex to prevent concurrent timetable commits from racing
let applyInFlight = false;

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    storage: 'local-json',
    aiProviders: {
      gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
      groq: Boolean(process.env.GROQ_API_KEY?.trim()),
      deterministicFallback: true,
    },
  });
});

app.get('/api/state', (_req, res) => {
  const state = stateRepository.load();
  const validation = validateTimetable(
    state.currentTimetable,
    state.resources,
    state.freeAvailability,
    state.activeDisruptions
  );
  res.json({ state, validation });
});

app.post('/api/disrupt', async (req, res) => {
  try {
    const rawText = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!rawText) {
      res.status(400).json({ error: 'Please enter a disruption message.' });
      return;
    }

    const state = stateRepository.load();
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
        canApply: false,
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
      state.freeAvailability
    );

    res.json(analysis);
  } catch (err) {
    console.error('Error analyzing disruption:', err);
    res.status(500).json({ error: 'Failed to analyze disruption. Please try again.' });
  }
});

app.post('/api/apply', (req, res) => {
  if (applyInFlight) {
    res.status(409).json({ error: 'Another timetable update is currently in progress. Retry.' });
    return;
  }

  applyInFlight = true;
  try {
    const rawText = typeof req.body?.rawText === 'string' ? req.body.rawText.trim() : '';
    const disruption = req.body?.disruption as Disruption | undefined;
    const expectedVersion =
      typeof req.body?.expectedVersion === 'number' ? req.body.expectedVersion : undefined;

    if (!disruption || !disruption.resourceId || !Array.isArray(disruption.affectedSlots)) {
      res.status(400).json({ error: 'Missing disruption payload to apply.' });
      return;
    }

    const state = stateRepository.load();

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
      state.freeAvailability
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
    };
    state.history.unshift(logEntry);

    stateRepository.save(state);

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

app.post('/api/reset', (_req, res) => {
  const state = stateRepository.reset();
  const validation = validateTimetable(
    state.currentTimetable,
    state.resources,
    state.freeAvailability,
    state.activeDisruptions
  );
  res.json({ state, validation });
});

app.listen(PORT, () => {
  console.log(`ClassRescue API server running on http://localhost:${PORT}`);
});
