import React, { useEffect, useState } from 'react';
import { Activity, Bot } from 'lucide-react';
import { ResilienceAnalytics } from '../../shared/types';
import { fetchAIExplanation, fetchAnalytics } from '../api';

interface Props {
  refreshKey: number;
}

export function ResilienceDashboardView({ refreshKey }: Props) {
  const [threshold, setThreshold] = useState(80);
  const [analytics, setAnalytics] = useState<ResilienceAnalytics | null>(null);
  const [report, setReport] = useState<{ text: string; source: string } | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetchAnalytics(threshold)
      .then(setAnalytics)
      .catch(() => setAnalytics(null));
  }, [threshold, refreshKey]);

  const handleGenerateReport = async () => {
    setLoading(true);
    try {
      const r = await fetchAIExplanation({ kind: 'coordinator_report', thresholdPct: threshold });
      setReport(r);
    } finally {
      setLoading(false);
    }
  };

  if (!analytics) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-6 text-sm text-slate-500">
        Loading resilience analytics...
      </div>
    );
  }

  if (analytics.totalScenariosEvaluated === 0) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2">
        <Activity className="w-8 h-8 text-indigo-400 mx-auto" />
        <h3 className="text-base font-bold text-slate-900">No Simulation Data Yet</h3>
        <p className="text-xs text-slate-500 max-w-md mx-auto">
          ClassRescue X never displays fabricated analytics. Run a manual scenario, batch simulation,
          or adversarial stress test to populate real metrics, bottleneck rankings, and breaking points.
        </p>
      </div>
    );
  }

  const total = analytics.totalScenariosEvaluated;
  const maxCost = Math.max(1, ...analytics.costTrend.map((c) => c.recoveryCost));

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Activity className="w-4 h-4 text-indigo-600" />
            Resilience Intelligence Dashboard
          </h2>
          <p className="text-xs text-slate-500">
            Computed strictly from {total} real solver evaluations across {analytics.totalRuns} run(s).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="flex items-center gap-2">
            <span className="font-medium text-slate-600">Threshold: {threshold}%</span>
            <input
              type="range"
              min={30}
              max={100}
              step={5}
              value={threshold}
              onChange={(e) => setThreshold(Number(e.target.value))}
            />
          </label>
          <button
            disabled={loading}
            onClick={handleGenerateReport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-semibold"
          >
            <Bot className="w-3.5 h-3.5" />
            {loading ? 'Generating...' : 'Coordinator Report'}
          </button>
        </div>
      </div>

      {report && (
        <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-4 text-xs text-indigo-950 whitespace-pre-line">
          <div className="font-bold uppercase text-[10px] mb-1">
            Coordinator Briefing ({report.source})
          </div>
          {report.text}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-xs text-slate-500">Scenario Feasibility</div>
          <div className="text-2xl font-bold text-emerald-700 mt-1">
            {analytics.wholeScenarioFeasibilityRatePct}%
          </div>
          <div className="text-[11px] text-slate-400">Full + no-impact</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-xs text-slate-500">Session Recovery Rate</div>
          <div className="text-2xl font-bold text-indigo-700 mt-1">
            {analytics.sessionRecoveryRatePct}%
          </div>
          <div className="text-[11px] text-slate-400">Individual sessions saved</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-xs text-slate-500">Avg / Worst Cost</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">
            {analytics.avgRecoveryCost} / {analytics.worstCaseRecoveryCost}
          </div>
          <div className="text-[11px] text-slate-400">{analytics.avgExecutionMs} ms avg solve</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4">
          <div className="text-xs text-slate-500">Breaking Point</div>
          <div className="text-2xl font-bold text-rose-700 mt-1">
            {analytics.breakingPointSeverity !== null
              ? `Sev ${analytics.breakingPointSeverity}`
              : 'None'}
          </div>
          <div className="text-[11px] text-slate-400">Below {threshold}% feasibility</div>
        </div>
      </div>

      {/* Outcome Distribution Stacked Bar */}
      <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <h3 className="text-sm font-bold text-slate-900">Outcome Distribution</h3>
        <div className="w-full h-5 rounded-full overflow-hidden flex bg-slate-100">
          {([
            ['full_recovery', 'bg-emerald-500'],
            ['no_impact', 'bg-slate-400'],
            ['partial_recovery', 'bg-amber-500'],
            ['unrecoverable', 'bg-red-500'],
          ] as const).map(([key, cls]) => {
            const count = analytics.outcomeDistribution[key];
            const w = total > 0 ? (count / total) * 100 : 0;
            return w > 0 ? <div key={key} className={cls} style={{ width: `${w}%` }} title={`${key}: ${count}`} /> : null;
          })}
        </div>
        <div className="flex flex-wrap gap-4 text-xs text-slate-700">
          <span><span className="inline-block w-2.5 h-2.5 rounded-full bg-emerald-500 mr-1" />Full Recovery: {analytics.outcomeDistribution.full_recovery}</span>
          <span><span className="inline-block w-2.5 h-2.5 rounded-full bg-slate-400 mr-1" />No Impact: {analytics.outcomeDistribution.no_impact}</span>
          <span><span className="inline-block w-2.5 h-2.5 rounded-full bg-amber-500 mr-1" />Partial: {analytics.outcomeDistribution.partial_recovery} ({analytics.partialRecoveryRatePct}%)</span>
          <span><span className="inline-block w-2.5 h-2.5 rounded-full bg-red-500 mr-1" />Unrecoverable: {analytics.unrecoverableRatePct}% ({analytics.outcomeDistribution.unrecoverable})</span>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Breaking Point Curve */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Breaking-Point Analysis</h3>
          <div className="space-y-2.5">
            {analytics.breakingPointCurve.map((step) => (
              <div key={step.severity} className="space-y-1 text-xs">
                <div className="flex justify-between">
                  <span className="font-semibold text-slate-800">
                    Severity {step.severity} ({step.scenariosTested} tests)
                  </span>
                  <span className={step.breachesThreshold ? 'font-bold text-red-700' : 'font-semibold text-emerald-700'}>
                    {step.feasibilityRatePct}% feasible {step.breachesThreshold ? '⚠ BREACH' : ''}
                  </span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full ${step.breachesThreshold ? 'bg-red-500' : 'bg-emerald-500'}`}
                    style={{ width: `${step.feasibilityRatePct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Recovery Cost Trend */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Recent Recovery Cost Trend</h3>
          <div className="h-36 flex items-end gap-1 pt-4">
            {analytics.costTrend.map((pt) => {
              const h = Math.max(6, Math.round((pt.recoveryCost / maxCost) * 100));
              const color =
                pt.outcome === 'unrecoverable'
                  ? 'bg-red-500'
                  : pt.outcome === 'partial_recovery'
                  ? 'bg-amber-500'
                  : pt.outcome === 'no_impact'
                  ? 'bg-slate-300'
                  : 'bg-indigo-500';
              return (
                <div
                  key={pt.index}
                  className="flex-1 flex flex-col items-center justify-end h-full"
                  title={`${pt.scenarioName}: cost ${pt.recoveryCost}`}
                >
                  <div className={`w-full rounded-t ${color}`} style={{ height: `${h}%` }} />
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Bottleneck Resources Table */}
      <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <h3 className="text-sm font-bold text-slate-900">Resource Bottleneck Frequency</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-2 px-3">Resource</th>
                <th className="py-2 px-3">Type</th>
                <th className="py-2 px-3">Scenarios</th>
                <th className="py-2 px-3">Failed</th>
                <th className="py-2 px-3">Failure Rate</th>
                <th className="py-2 px-3">Avg Cost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {analytics.bottleneckResources.map((b) => (
                <tr key={b.resourceId}>
                  <td className="py-2 px-3 font-semibold text-slate-900">{b.resourceName}</td>
                  <td className="py-2 px-3 capitalize">{b.roomKind ?? b.resourceType}</td>
                  <td className="py-2 px-3">{b.scenariosAppeared}</td>
                  <td className="py-2 px-3">{b.failedScenarios}</td>
                  <td className="py-2 px-3 font-bold text-rose-700">{b.failureFrequencyPct}%</td>
                  <td className="py-2 px-3">{b.avgCostWhenInvolved}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
