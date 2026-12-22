import React from 'react';
import { Database, History, RotateCcw, ShieldCheck } from 'lucide-react';
import { AppState } from '../../shared/types';
import { HealthPayload } from '../api';

interface Props {
  appState: AppState;
  health: HealthPayload | null;
  onRollback: (version: number) => void;
}

export function SystemStatusView({ appState, health, onRollback }: Props) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Database className="w-4 h-4 text-indigo-600" />
            Persistence Layer
          </div>
          <p className="text-xs text-slate-700">
            Active mode: <strong className="uppercase">{health?.storage ?? 'unknown'}</strong>
          </p>
          <p className="text-xs text-slate-500">
            Supabase credentials:{' '}
            {health?.supabaseConfigured ? (
              <span className="text-emerald-700 font-semibold">Configured</span>
            ) : (
              <span className="text-amber-700 font-semibold">Not configured (local JSON active)</span>
            )}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            Security &amp; Limits
          </div>
          <ul className="text-xs text-slate-600 space-y-1">
            <li>Coordinator Auth Token: <strong>{health?.authRequired ? 'Enforced' : 'Open (Demo Mode)'}</strong></li>
            <li>Rate Limit: <strong>{health?.limits.rateLimitPerMinute ?? 180}/min</strong></li>
            <li>Max Batch Size: <strong>{health?.limits.maxBatchScenarios ?? 60}</strong></li>
            <li>Max Adversarial Evals: <strong>{health?.limits.maxAdversarialEvaluations ?? 160}</strong></li>
          </ul>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
          <div className="text-sm font-bold text-slate-900">AI Providers</div>
          <ul className="text-xs text-slate-600 space-y-1">
            <li>Gemini: <strong>{health?.aiProviders.gemini ? 'Active' : 'No key set'}</strong></li>
            <li>Groq: <strong>{health?.aiProviders.groq ? 'Active' : 'No key set'}</strong></li>
            <li>Deterministic Fallback: <strong className="text-emerald-700">Always Active</strong></li>
          </ul>
        </div>
      </div>

      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <History className="w-4 h-4 text-slate-500" />
          Version History &amp; Rollback
        </h3>
        <div className="space-y-2.5">
          <div className="rounded-xl border border-slate-200 p-3 flex items-center justify-between text-xs bg-slate-50">
            <div>
              <span className="font-bold text-slate-900">v1 — Baseline AIgnite 2026 PDF Sample</span>
              <p className="text-slate-500">Original 4-row timetable &amp; exact availability table</p>
            </div>
            {appState.version !== 1 && (
              <button
                onClick={() => onRollback(1)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-300 font-semibold hover:bg-slate-100"
              >
                <RotateCcw className="w-3 h-3" /> Rollback
              </button>
            )}
          </div>
          {appState.history.map((log) => (
            <div key={log.id} className="rounded-xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <span className="font-bold text-slate-900">
                  v{log.version} — &ldquo;{log.rawText}&rdquo;
                </span>
                <p className="text-slate-600 mt-0.5">{log.summary}</p>
              </div>
              {log.snapshot && log.version !== appState.version && (
                <button
                  onClick={() => onRollback(log.version)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-300 font-semibold hover:bg-slate-100"
                >
                  <RotateCcw className="w-3 h-3" /> Rollback
                </button>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
