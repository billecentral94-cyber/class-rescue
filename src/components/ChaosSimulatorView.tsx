import React, { useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Flame,
  Plus,
  ShieldAlert,
  Shuffle,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  AdversarialReport,
  AppState,
  ChaosCategory,
  ORDERED_SLOTS,
  RecoveryStrategy,
  SLOT_SHORT_LABELS,
  SimulationResult,
  TimeSlot,
} from '../../shared/types';
import {
  fetchAIExplanation,
  parseNLScenario,
  runAdversarialTest,
  runChaosSimulation,
} from '../api';

interface Props {
  appState: AppState;
  onDataChanged: () => void;
  latestAdversarial?: AdversarialReport;
}

const OUTCOME_BADGE: Record<string, string> = {
  full_recovery: 'bg-emerald-100 text-emerald-800',
  partial_recovery: 'bg-amber-100 text-amber-800',
  unrecoverable: 'bg-red-100 text-red-800',
  no_impact: 'bg-slate-100 text-slate-700',
};

export function ChaosSimulatorView({ appState, onDataChanged, latestAdversarial }: Props) {
  const [strategy, setStrategy] = useState<RecoveryStrategy>('balanced');
  const [useBase, setUseBase] = useState(true);
  const [manualName, setManualName] = useState('');
  const [events, setEvents] = useState<{ resourceId: string; affectedSlots: TimeSlot[] }[]>([
    { resourceId: 'patil', affectedSlots: ['11-12', '12-1'] },
    { resourceId: 'lab-2', affectedSlots: [...ORDERED_SLOTS] },
  ]);

  const [nlText, setNlText] = useState('Patil leave after 11 and Lab 2 down today');
  const [seed, setSeed] = useState(42);
  const [severity, setSeverity] = useState(2);
  const [categories, setCategories] = useState<ChaosCategory[]>([
    'faculty_absence',
    'room_unavailability',
    'lab_failure',
  ]);

  const [maxComboSize, setMaxComboSize] = useState(2);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<SimulationResult | null>(null);
  const [advReport, setAdvReport] = useState<AdversarialReport | null>(latestAdversarial ?? null);
  const [aiNote, setAiNote] = useState<{ text: string; source: string } | null>(null);

  const toggleCategory = (cat: ChaosCategory) => {
    setCategories((prev) =>
      prev.includes(cat) ? (prev.length > 1 ? prev.filter((c) => c !== cat) : prev) : [...prev, cat]
    );
  };

  const toggleSlot = (idx: number, slot: TimeSlot) => {
    setEvents((prev) =>
      prev.map((ev, i) => {
        if (i !== idx) return ev;
        const has = ev.affectedSlots.includes(slot);
        const next = has ? ev.affectedSlots.filter((s) => s !== slot) : [...ev.affectedSlots, slot];
        return { ...ev, affectedSlots: next.length > 0 ? next : [slot] };
      })
    );
  };

  const handleRunManual = async () => {
    setError(null);
    setAiNote(null);
    setLoading(true);
    try {
      const res = await runChaosSimulation({
        mode: 'manual',
        name: manualName || undefined,
        events,
        strategy,
        useBaseTimetable: useBase,
      });
      setLastResult(res.result);
      onDataChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Manual simulation failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRunRandom = async () => {
    setError(null);
    setAiNote(null);
    setLoading(true);
    try {
      const res = await runChaosSimulation({
        mode: 'random',
        seed,
        severity,
        categories,
        strategy,
        useBaseTimetable: useBase,
      });
      setLastResult(res.result);
      onDataChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Random simulation failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleParseAndRunNL = async () => {
    setError(null);
    setAiNote(null);
    setLoading(true);
    try {
      const parsed = await parseNLScenario(nlText);
      if (!parsed.scenario) {
        setError(parsed.clarification || 'Could not parse chaos scenario.');
        return;
      }
      const res = await runChaosSimulation({
        mode: 'manual',
        name: parsed.scenario.name,
        events: parsed.scenario.events.map((e) => ({
          resourceId: e.resourceId,
          affectedSlots: e.affectedSlots,
        })),
        strategy,
        useBaseTimetable: useBase,
      });
      setLastResult(res.result);
      onDataChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'NL scenario simulation failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRunAdversarial = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await runAdversarialTest({
        maxCombinationSize: maxComboSize,
        maxEvaluations: 140,
        strategy,
      });
      setAdvReport(res.report);
      onDataChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Adversarial stress test failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleExplain = async () => {
    if (!lastResult) return;
    setLoading(true);
    try {
      const exp = await fetchAIExplanation({ kind: 'simulation', resultId: lastResult.id });
      setAiNote(exp);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to explain simulation.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-gradient-to-r from-slate-900 to-indigo-950 text-white rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2">
            <Flame className="w-5 h-5 text-amber-400" />
            Academic Chaos Simulator
          </h2>
          <p className="text-xs text-slate-300 mt-1 max-w-2xl">
            Hypothetical multi-disruption stress tests use the real exact backtracking solver and
            independent validator — the official timetable is <strong>never</strong> mutated.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={strategy}
            onChange={(e) => setStrategy(e.target.value as RecoveryStrategy)}
            className="rounded-lg bg-white/10 border border-white/20 text-white px-2.5 py-1.5"
          >
            <option value="balanced" className="text-slate-900">Balanced</option>
            <option value="minimum_changes" className="text-slate-900">Min Changes</option>
            <option value="student_first" className="text-slate-900">Student-First</option>
            <option value="faculty_first" className="text-slate-900">Faculty-First</option>
          </select>
          <label className="flex items-center gap-1.5 bg-white/10 px-2.5 py-1.5 rounded-lg cursor-pointer">
            <input
              type="checkbox"
              checked={useBase}
              onChange={(e) => setUseBase(e.target.checked)}
              className="rounded"
            />
            Test vs Base v1
          </label>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl px-4 py-3 text-sm">
          {error}
        </div>
      )}

      {/* NL Multi-Disruption Builder */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <Bot className="w-4 h-4 text-indigo-600" />
          Natural-Language Chaos Scenario
        </h3>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            value={nlText}
            onChange={(e) => setNlText(e.target.value)}
            placeholder="e.g. Patil leave after 11 and Lab 2 down today"
            className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-sm"
          />
          <button
            disabled={loading || !nlText.trim()}
            onClick={handleParseAndRunNL}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold"
          >
            Simulate Scenario
          </button>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Manual Multi-Disruption Builder */}
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Manual Multi-Disruption Builder</h3>
            <button
              type="button"
              onClick={() =>
                setEvents((prev) => [
                  ...prev,
                  { resourceId: appState.resources[0].id, affectedSlots: [...ORDERED_SLOTS] },
                ])
              }
              className="text-xs font-semibold text-indigo-600 inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Add Event
            </button>
          </div>

          <input
            value={manualName}
            onChange={(e) => setManualName(e.target.value)}
            placeholder="Optional scenario name..."
            className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          />

          <div className="space-y-2.5">
            {events.map((ev, idx) => (
              <div key={idx} className="rounded-xl border border-slate-200 p-3 space-y-2 bg-slate-50/70">
                <div className="flex items-center gap-2">
                  <select
                    value={ev.resourceId}
                    onChange={(e) =>
                      setEvents((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, resourceId: e.target.value } : item
                        )
                      )
                    }
                    className="flex-1 rounded-lg border border-slate-300 px-2 py-1 text-xs bg-white"
                  >
                    {appState.resources.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.type === 'teacher' ? 'Faculty' : r.roomKind})
                      </option>
                    ))}
                  </select>
                  {events.length > 1 && (
                    <button
                      onClick={() => setEvents((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ORDERED_SLOTS.map((slot) => {
                    const active = ev.affectedSlots.includes(slot);
                    return (
                      <button
                        key={slot}
                        type="button"
                        onClick={() => toggleSlot(idx, slot)}
                        className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border ${
                          active
                            ? 'bg-rose-600 text-white border-rose-600'
                            : 'bg-white text-slate-600 border-slate-300'
                        }`}
                      >
                        {SLOT_SHORT_LABELS[slot]}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <button
            disabled={loading}
            onClick={handleRunManual}
            className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2"
          >
            <Zap className="w-4 h-4 text-amber-400" />
            Run Manual Chaos Simulation
          </button>
        </section>

        {/* Seeded Random + Adversarial */}
        <div className="space-y-6">
          <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Shuffle className="w-4 h-4 text-sky-600" />
              Reproducible Seeded Scenario Generator
            </h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-slate-600 font-medium">PRNG Seed</span>
                <input
                  type="number"
                  value={seed}
                  onChange={(e) => setSeed(Number(e.target.value) || 0)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-600 font-medium">Severity (# failures)</span>
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={severity}
                  onChange={(e) => setSeverity(Math.max(1, Math.min(5, Number(e.target.value) || 1)))}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                />
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              {(['faculty_absence', 'room_unavailability', 'lab_failure'] as ChaosCategory[]).map(
                (cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => toggleCategory(cat)}
                    className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border ${
                      categories.includes(cat)
                        ? 'bg-sky-600 text-white border-sky-600'
                        : 'bg-white text-slate-600 border-slate-300'
                    }`}
                  >
                    {cat.replace('_', ' ')}
                  </button>
                )
              )}
            </div>
            <button
              disabled={loading}
              onClick={handleRunRandom}
              className="w-full py-2 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-sm font-semibold"
            >
              Generate &amp; Simulate (Seed {seed})
            </button>
          </section>

          <section className="bg-white rounded-2xl border border-rose-200 shadow-sm p-5 space-y-3">
            <h3 className="text-sm font-bold text-rose-900 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-600" />
              Adversarial Stress Tester
            </h3>
            <p className="text-xs text-slate-600">
              Systematically searches combinations of all-day failures to discover minimal
              infeasible sets and worst-case recovery costs.
            </p>
            <div className="flex items-center gap-3 text-xs">
              <span className="font-medium text-slate-700">Max combination size (k):</span>
              {[1, 2, 3].map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setMaxComboSize(k)}
                  className={`px-3 py-1 rounded-lg border font-semibold ${
                    maxComboSize === k
                      ? 'bg-rose-600 text-white border-rose-600'
                      : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  k ≤ {k}
                </button>
              ))}
            </div>
            <button
              disabled={loading}
              onClick={handleRunAdversarial}
              className="w-full py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-sm font-semibold"
            >
              Run Adversarial Search
            </button>
          </section>
        </div>
      </div>

      {/* Latest Simulation Outcome */}
      {lastResult && (
        <section className="bg-white rounded-2xl border-2 border-indigo-200 shadow-sm p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span
                className={`text-xs font-bold uppercase px-2.5 py-0.5 rounded-full ${
                  OUTCOME_BADGE[lastResult.outcome]
                }`}
              >
                {lastResult.outcome.replace('_', ' ')}
              </span>
              <h3 className="text-base font-bold text-slate-900 mt-1">{lastResult.scenarioName}</h3>
            </div>
            <button
              onClick={handleExplain}
              className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100"
            >
              Explain Result
            </button>
          </div>
          <p className="text-sm text-slate-700">{lastResult.summary}</p>
          <div className="flex flex-wrap gap-3 text-xs text-slate-600">
            <span>Affected: <strong>{lastResult.affectedSessions}</strong></span>
            <span>Recovered: <strong>{lastResult.recoveredSessions}</strong></span>
            <span>Unresolved: <strong>{lastResult.unresolvedSessions}</strong></span>
            <span>Recovery Cost: <strong>{lastResult.recoveryCost}</strong></span>
            <span>Validator: <strong>{lastResult.validationPassed ? 'PASSED' : 'FAILED'}</strong></span>
            <span>Time: <strong>{lastResult.executionMs} ms</strong></span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {lastResult.events.map((ev, i) => (
              <span key={i} className="text-[11px] px-2 py-0.5 rounded bg-rose-50 text-rose-800 border border-rose-200">
                {ev.label}
              </span>
            ))}
          </div>
          {aiNote && (
            <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3 text-xs text-indigo-950 whitespace-pre-line">
              <div className="font-bold mb-1 uppercase text-[10px]">
                Explanation ({aiNote.source})
              </div>
              {aiNote.text}
            </div>
          )}
        </section>
      )}

      {/* Adversarial Report */}
      {advReport && (
        <section className="bg-white rounded-2xl border border-rose-200 shadow-sm p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-rose-900 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" />
              Adversarial Discovery Report
            </h3>
            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700">
              {advReport.searchLimits.evaluatedCombinations}/{advReport.searchLimits.totalPossibleInScope} combos ·{' '}
              {advReport.searchLimits.exhaustive ? 'Exhaustive in scope' : 'Bounded heuristic'}
            </span>
          </div>
          <p className="text-xs text-slate-700">{advReport.summary}</p>
          {advReport.minimalInfeasible.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase text-slate-500">
                Minimal Infeasible Combinations
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {advReport.minimalInfeasible.map((f) => (
                  <div key={f.scenario.id} className="rounded-xl border border-rose-200 bg-rose-50/60 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-rose-950">{f.scenario.name}</span>
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white border border-rose-200">
                        {f.proofStatus.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-rose-900 mt-1">{f.explanation}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
