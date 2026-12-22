import React, { useState } from 'react';
import { Layers, Play, Square, Trash2 } from 'lucide-react';
import { ChaosCategory, ChaosStore, RecoveryStrategy } from '../../shared/types';
import { cancelJob, clearChaosHistory, launchBatchSimulation } from '../api';

interface Props {
  chaosStore: ChaosStore;
  onDataChanged: () => void;
}

const STATUS_BADGE: Record<string, string> = {
  queued: 'bg-slate-100 text-slate-700',
  running: 'bg-sky-100 text-sky-800',
  completed: 'bg-emerald-100 text-emerald-800',
  failed: 'bg-red-100 text-red-800',
  cancelled: 'bg-amber-100 text-amber-800',
};

export function BatchCompareView({ chaosStore, onDataChanged }: Props) {
  const [seed, setSeed] = useState(101);
  const [count, setCount] = useState(15);
  const [minSev, setMinSev] = useState(1);
  const [maxSev, setMaxSev] = useState(3);
  const [strategy, setStrategy] = useState<RecoveryStrategy>('balanced');
  const [filterOutcome, setFilterOutcome] = useState<string>('all');
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLaunch = async () => {
    setError(null);
    setLaunching(true);
    try {
      await launchBatchSimulation({
        seed,
        count,
        minSeverity: minSev,
        maxSeverity: Math.max(minSev, maxSev),
        categories: ['faculty_absence', 'room_unavailability', 'lab_failure'] as ChaosCategory[],
        strategy,
        useBaseTimetable: true,
      });
      onDataChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to launch batch job.');
    } finally {
      setLaunching(false);
    }
  };

  const handleCancel = async (id: string) => {
    try {
      await cancelJob(id);
      onDataChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Cancel failed.');
    }
  };

  const handleClear = async () => {
    if (!window.confirm('Clear all saved simulation runs, scenarios, and results?')) return;
    await clearChaosHistory();
    onDataChanged();
  };

  const filteredResults = chaosStore.results.filter((r) =>
    filterOutcome === 'all' ? true : r.outcome === filterOutcome
  );

  return (
    <div className="space-y-6">
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Layers className="w-4 h-4 text-indigo-600" />
              Persistent Batch Simulation Jobs
            </h2>
            <p className="text-xs text-slate-500">
              Jobs run asynchronously with live persisted progress and survive browser refreshes.
            </p>
          </div>
          {chaosStore.results.length > 0 && (
            <button
              onClick={handleClear}
              className="text-xs font-medium text-red-600 hover:text-red-800 inline-flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" /> Clear History
            </button>
          )}
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl px-3 py-2 text-xs">
            {error}
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
          <label className="space-y-1">
            <span className="font-medium text-slate-600">Seed</span>
            <input
              type="number"
              value={seed}
              onChange={(e) => setSeed(Number(e.target.value) || 0)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
            />
          </label>
          <label className="space-y-1">
            <span className="font-medium text-slate-600">Count (1–60)</span>
            <input
              type="number"
              min={1}
              max={60}
              value={count}
              onChange={(e) => setCount(Math.max(1, Math.min(60, Number(e.target.value) || 1)))}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
            />
          </label>
          <label className="space-y-1">
            <span className="font-medium text-slate-600">Min Sev</span>
            <input
              type="number"
              min={1}
              max={5}
              value={minSev}
              onChange={(e) => setMinSev(Math.max(1, Math.min(5, Number(e.target.value) || 1)))}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
            />
          </label>
          <label className="space-y-1">
            <span className="font-medium text-slate-600">Max Sev</span>
            <input
              type="number"
              min={1}
              max={5}
              value={maxSev}
              onChange={(e) => setMaxSev(Math.max(1, Math.min(5, Number(e.target.value) || 1)))}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
            />
          </label>
          <label className="space-y-1">
            <span className="font-medium text-slate-600">Strategy</span>
            <select
              value={strategy}
              onChange={(e) => setStrategy(e.target.value as RecoveryStrategy)}
              className="w-full rounded-lg border border-slate-300 px-2 py-1.5 bg-white"
            >
              <option value="balanced">Balanced</option>
              <option value="minimum_changes">Min Changes</option>
              <option value="student_first">Student-First</option>
              <option value="faculty_first">Faculty-First</option>
            </select>
          </label>
        </div>

        <button
          disabled={launching}
          onClick={handleLaunch}
          className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2"
        >
          <Play className="w-4 h-4" />
          {launching ? 'Launching...' : `Launch Batch Job (${count} scenarios)`}
        </button>
      </section>

      {/* Jobs list */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
        <h3 className="text-sm font-bold text-slate-900">Simulation Jobs ({chaosStore.jobs.length})</h3>
        {chaosStore.jobs.length === 0 ? (
          <p className="text-xs text-slate-500">No simulation jobs yet. Launch a batch above.</p>
        ) : (
          <div className="space-y-2.5">
            {chaosStore.jobs.slice(0, 15).map((job) => {
              const pct =
                job.totalScenarios > 0
                  ? Math.round((job.completedScenarios / job.totalScenarios) * 100)
                  : 0;
              return (
                <div key={job.id} className="rounded-xl border border-slate-200 p-3.5 text-xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900">{job.name}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${STATUS_BADGE[job.status]}`}>
                        {job.status}
                      </span>
                      <span className="text-slate-400 uppercase text-[10px]">{job.kind}</span>
                    </div>
                    {(job.status === 'queued' || job.status === 'running') && (
                      <button
                        onClick={() => handleCancel(job.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-50 border border-amber-200 text-amber-800 font-semibold"
                      >
                        <Square className="w-3 h-3" /> Cancel
                      </button>
                    )}
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        job.status === 'failed'
                          ? 'bg-red-500'
                          : job.status === 'cancelled'
                          ? 'bg-amber-500'
                          : 'bg-indigo-600'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="flex flex-wrap justify-between text-[11px] text-slate-500">
                    <span>
                      {job.completedScenarios}/{job.totalScenarios} scenarios ({pct}%)
                    </span>
                    <span>{new Date(job.createdAt).toLocaleTimeString()}</span>
                  </div>
                  {job.errorMessage && (
                    <p className="text-red-700 font-medium">{job.errorMessage}</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Scenario Comparison Table */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900">
            Scenario Comparison ({filteredResults.length})
          </h3>
          <select
            value={filterOutcome}
            onChange={(e) => setFilterOutcome(e.target.value)}
            className="text-xs rounded-lg border border-slate-300 px-2.5 py-1 bg-white"
          >
            <option value="all">All Outcomes</option>
            <option value="full_recovery">Full Recovery</option>
            <option value="partial_recovery">Partial Recovery</option>
            <option value="unrecoverable">Unrecoverable</option>
            <option value="no_impact">No Impact</option>
          </select>
        </div>

        {filteredResults.length === 0 ? (
          <p className="text-xs text-slate-500">No simulation results match this filter.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-2 px-3">Scenario</th>
                  <th className="py-2 px-3">Sev</th>
                  <th className="py-2 px-3">Outcome</th>
                  <th className="py-2 px-3">Rec/Aff</th>
                  <th className="py-2 px-3">Cost</th>
                  <th className="py-2 px-3">Changes</th>
                  <th className="py-2 px-3">Valid</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredResults.slice(0, 50).map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="py-2 px-3 font-medium text-slate-800 max-w-xs truncate">
                      {r.scenarioName}
                    </td>
                    <td className="py-2 px-3">{r.severity}</td>
                    <td className="py-2 px-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          r.outcome === 'full_recovery'
                            ? 'bg-emerald-100 text-emerald-800'
                            : r.outcome === 'partial_recovery'
                            ? 'bg-amber-100 text-amber-800'
                            : r.outcome === 'unrecoverable'
                            ? 'bg-red-100 text-red-800'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {r.outcome.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="py-2 px-3">
                      {r.recoveredSessions}/{r.affectedSessions}
                    </td>
                    <td className="py-2 px-3 font-semibold">{r.recoveryCost}</td>
                    <td className="py-2 px-3">{r.timetableChanges}</td>
                    <td className="py-2 px-3">{r.validationPassed ? '✓' : '✗'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
