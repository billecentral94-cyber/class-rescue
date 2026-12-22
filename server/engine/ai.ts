import {
  ChaosScenario,
  ORDERED_SLOTS,
  OptimizerReport,
  ParserSource,
  ResilienceAnalytics,
  Resource,
  SimulationResult,
} from '../../shared/types.js';
import { buildManualScenario } from './chaos.js';
import { deterministicParseDisruption } from './parser.js';
import { AppState } from '../../shared/types.js';

export interface AIExplanationResponse {
  text: string;
  source: ParserSource;
}

async function callGeminiText(prompt: string): Promise<string | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  const custom = process.env.GEMINI_MODEL?.trim();
  const defaults = [
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-2.5-flash',
    'gemini-3.8-flash',
  ];
  const models = custom ? [custom, ...defaults.filter((m) => m !== custom)] : defaults;

  for (const model of models) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          model
        )}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.2 },
          }),
          signal: AbortSignal.timeout(8000),
        }
      );
      if (!res.ok) continue;
      const data = (await res.json()) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (text) return text;
    } catch {
      continue;
    }
  }
  return null;
}

async function callGroqText(prompt: string): Promise<string | null> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) return null;
  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'llama-3.1-8b-instant',
        temperature: 0.2,
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    return data.choices?.[0]?.message?.content?.trim() ?? null;
  } catch {
    return null;
  }
}

async function generateWithFallback(
  prompt: string,
  deterministicFallback: string
): Promise<AIExplanationResponse> {
  const g = await callGeminiText(prompt);
  if (g) return { text: g, source: 'gemini' };
  const q = await callGroqText(prompt);
  if (q) return { text: q, source: 'groq' };
  return { text: deterministicFallback, source: 'deterministic' };
}

/**
 * Natural-language Chaos Scenario Builder.
 * Splits multi-disruption descriptions (e.g. "Patil leave after 11 and Lab 2 down today")
 * into strictly validated ScenarioEvents against actual database resources.
 */
export async function parseNaturalLanguageScenario(
  rawText: string,
  state: AppState
): Promise<{ scenario: ChaosScenario | null; source: ParserSource; clarification?: string }> {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      scenario: null,
      source: 'deterministic',
      clarification: 'Describe one or more disruptions (e.g., "Patil on leave after 11 and Lab 2 down today").',
    };
  }

  // Deterministic split by conjunctions / commas / semicolons
  const clauses = trimmed
    .split(/\s*(?:\band\b|\+|;|,|\bplus\b)\s*/i)
    .map((c) => c.trim())
    .filter((c) => c.length > 0);

  const parsedEvents: { resourceId: string; affectedSlots: typeof ORDERED_SLOTS }[] = [];
  const unresolvedClauses: string[] = [];

  for (const clause of clauses) {
    const p = deterministicParseDisruption(clause, state.resources);
    if (p.understood && p.resourceId && p.affectedSlots && p.affectedSlots.length > 0) {
      parsedEvents.push({ resourceId: p.resourceId, affectedSlots: p.affectedSlots });
    } else {
      unresolvedClauses.push(`"${clause}": ${p.clarificationQuestion ?? 'unclear'}`);
    }
  }

  if (parsedEvents.length === 0 || unresolvedClauses.length > 0) {
    return {
      scenario: null,
      source: 'deterministic',
      clarification: `Could not validate every disruption clause — ${unresolvedClauses.join(' | ')}`,
    };
  }

  const scenario = buildManualScenario(
    `NL Chaos Scenario (${parsedEvents.length} events)`,
    parsedEvents,
    state,
    trimmed
  );
  scenario.source = 'ai_nl';
  return { scenario, source: 'deterministic' };
}

/**
 * Explains a simulation result clearly without ever inventing resources or outcomes.
 */
export async function explainSimulationResult(
  result: SimulationResult,
  resources: Resource[]
): Promise<AIExplanationResponse> {
  const resNames = (id: string) => resources.find((r) => r.id === id)?.name ?? id;
  const fallback = [
    `Scenario "${result.scenarioName}" (${result.outcome.replace('_', ' ')}): ${result.recoveredSessions}/${result.affectedSessions} affected sessions recovered, ${result.unresolvedSessions} unresolved.`,
    `Recovery cost: ${result.recoveryCost} | Timetable changes: ${result.timetableChanges} | Independent validation: ${result.validationPassed ? 'PASSED' : 'FAILED'}.`,
    result.changes.length > 0
      ? result.changes
          .map((c) =>
            c.after
              ? `- ${c.className} ${c.subject}: ${resNames(c.before.teacherId)}/${resNames(c.before.roomId)} (${c.before.slot}) → ${resNames(c.after.teacherId)}/${resNames(c.after.roomId)} (${c.after.slot})`
              : `- ${c.className} ${c.subject} (${c.before.slot}): UNRESOLVED — ${c.reason}`
          )
          .join('\n')
      : 'No timetable edits were required.',
  ].join(' ');

  const prompt = `Summarize this VERIFIED timetable simulation result in 3 concise plain-English sentences.
Do NOT invent any teacher, room, or metric not listed below.
Data: ${JSON.stringify({
    scenario: result.scenarioName,
    outcome: result.outcome,
    affected: result.affectedSessions,
    recovered: result.recoveredSessions,
    unresolved: result.unresolvedSessions,
    cost: result.recoveryCost,
    changes: result.timetableChanges,
    validationPassed: result.validationPassed,
    summary: result.summary,
  })}`;

  return generateWithFallback(prompt, fallback);
}

/**
 * Generates an executive coordinator resilience report from real analytics.
 */
export async function generateCoordinatorReport(
  analytics: ResilienceAnalytics,
  optimizer?: OptimizerReport
): Promise<AIExplanationResponse> {
  const topBottleneck = analytics.bottleneckResources[0];
  const fallbackLines = [
    `ClassRescue X Coordinator Resilience Report`,
    `- Scenarios evaluated: ${analytics.totalScenariosEvaluated} across ${analytics.totalRuns} simulation runs.`,
    `- Whole-scenario feasibility: ${analytics.wholeScenarioFeasibilityRatePct}% | Session recovery rate: ${analytics.sessionRecoveryRatePct}%.`,
    `- Average recovery cost: ${analytics.avgRecoveryCost} | Worst-case cost: ${analytics.worstCaseRecoveryCost}.`,
    `- Breaking point (threshold ${analytics.thresholdPct}%): ${
      analytics.breakingPointSeverity !== null
        ? `Severity ${analytics.breakingPointSeverity} simultaneous disruptions`
        : 'Not breached in tested scenarios'
    }.`,
    topBottleneck
      ? `- Top bottleneck: ${topBottleneck.resourceName} (${topBottleneck.failureFrequencyPct}% failure frequency across ${topBottleneck.scenariosAppeared} scenarios).`
      : `- Top bottleneck: Run a batch simulation to identify bottlenecks.`,
  ];
  if (optimizer) {
    fallbackLines.push(`- Recommended strategy: ${optimizer.bestStrategy} — ${optimizer.tradeOffSummary}`);
  }
  const fallback = fallbackLines.join('\n');

  const prompt = `Write a concise coordinator briefing based strictly on these real resilience metrics (no invented facts):
${JSON.stringify({
  totalScenarios: analytics.totalScenariosEvaluated,
  feasibilityPct: analytics.wholeScenarioFeasibilityRatePct,
  sessionRecoveryPct: analytics.sessionRecoveryRatePct,
  avgCost: analytics.avgRecoveryCost,
  worstCost: analytics.worstCaseRecoveryCost,
  breakingPointSeverity: analytics.breakingPointSeverity,
  thresholdPct: analytics.thresholdPct,
  topBottleneck: topBottleneck?.resourceName ?? null,
  bestStrategy: optimizer?.bestStrategy ?? null,
})}`;

  return generateWithFallback(prompt, fallback);
}
