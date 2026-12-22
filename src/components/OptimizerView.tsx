import React, { useState } from 'react';
import { Sliders, Trophy } from 'lucide-react';
import { OptimizerReport } from '../../shared/types';
import { evaluateOptimizer } from '../api';

export function OptimizerView() {
  const [alpha, setAlpha] = useState(1);
  const [beta, setBeta] = useState(0.6);
  const [gamma, setGamma] = useState(0.25);
  const [seed, setSeed] = useState(42);
  const [count, setCount] = useState(12);
  const [disruptionMessage, setDisruptionMessage] = useState('Patil sir is on leave after 11');
  const [report, setReport] = useState<OptimizerReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleEvaluate = async () => {
    setError(null);
    setLoading(true);
    try {
      const r = await evaluateOptimizer({
        weights: { alpha, beta, gamma },
        testScenarioCount: count,
        seed,
        disruptionMessage: disruptionMessage.trim() || undefined,
      });
      setReport(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to evaluate strategies.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Sliders className="w-4 h-4 text-indigo-600" />
            Advanced Recovery Optimizer &amp; Student Experience Intelligence
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 font-mono">
            J(T) = α·D(T) + β·ExpectedRecoveryCost(T) + γ·WorstCaseRecoveryCost(T)
          </p>
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl px-3 py-2 text-xs">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <label className="space-y-1">
            <span className="font-semibold text-slate-700">α (Inconvenience D): {alpha}</span>
            <input type="range" min={0} max={3} step={0.1} value={alpha} onChange={(e) => setAlpha(Number(e.target.value))} className="w-full" />
          </label>
          <label className="space-y-1">
            <span className="font-semibold text-slate-700">β (Expected Cost): {beta}</span>
            <input type="range" min={0} max={3} step={0.1} value={beta} onChange={(e) => setBeta(Number(e.target.value))} className="w-full" />
          </label>
          <label className="space-y-1">
            <span className="font-semibold text-slate-700">γ (Worst-Case Cost): {gamma}</span>
            <input type="range" min={0} max={3} step={0.1} value={gamma} onChange={(e) => setGamma(Number(e.target.value))} className="w-full" />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <label className="space-y-1 sm:col-span-2">
            <span className="font-medium text-slate-600">Optional disruption to compare strategies on</span>
            <input
              value={disruptionMessage}
              onChange={(e) => setDisruptionMessage(e.target.value)}
              placeholder='Leave empty to evaluate current timetable'
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="font-medium text-slate-600">Seed</span>
              <input type="number" value={seed} onChange={(e) => setSeed(Number(e.target.value) || 0)} className="w-full rounded-lg border border-slate-300 px-2 py-1.5" />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-600">Scenarios</span>
              <input type="number" min={4} max={30} value={count} onChange={(e) => setCount(Math.max(4, Math.min(30, Number(e.target.value) || 4)))} className="w-full rounded-lg border border-slate-300 px-2 py-1.5" />
            </label>
          </div>
        </div>

        <button
          disabled={loading}
          onClick={handleEvaluate}
          className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold"
        >
          {loading ? 'Evaluating Strategies...' : 'Evaluate All 4 Recovery Strategies'}
        </button>
      </section>

      {report && (
        <section className="space-y-4">
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 text-sm text-emerald-950 flex items-start gap-2.5">
            <Trophy className="w-5 h-5 text-emerald-600 mt-0.5 shrink-0" />
            <div>
              <p className="font-bold">Trade-off Summary ({report.testedScenarioCount} tested scenarios)</p>
              <p className="text-xs mt-0.5">{report.tradeOffSummary}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {report.candidates.map((c, idx) => (
              <div
                key={c.id}
                className={`rounded-2xl border p-4 bg-white shadow-sm space-y-2 ${
                  idx === 0 ? 'border-emerald-400 ring-1 ring-emerald-200' : 'border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900">{c.label}</h3>
                  <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-800">
                    J(T) = {c.objectiveJ}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="bg-slate-50 rounded-lg p-2">
                    <div className="text-[10px] text-slate-500">D(T)</div>
                    <div className="font-bold">{c.inconvenienceD}</div>
                  </div>
                  <div className="bg-slate-50 rounded-lg p-2">
                    <div className="text-[10px] text-slate-500">Expected</div>
                    <div className="font-bold">{c.expectedRecoveryCost}</div>
                  </div>
                  <div className="bg-slate-50 rounded-lg p-2">
                    <div className="text-[10px] text-slate-500">Worst-Case</div>
                    <div className="font-bold">{c.worstCaseRecoveryCost}</div>
                  </div>
                </div>
                <div className="text-[11px] text-slate-600">
                  Free gaps: <strong>{c.studentMetrics.unexpectedFreePeriods}</strong> ·
                  Max consecutive: <strong>{c.studentMetrics.maxConsecutiveLectures}</strong> ·
                  Room changes: <strong>{c.studentMetrics.totalRoomChanges}</strong> ·
                  Feasibility: <strong>{c.feasibilityRatePct}%</strong>
                </div>
                <p className="text-[11px] text-slate-500">{c.explanation}</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
