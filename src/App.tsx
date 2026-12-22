import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardCopy,
  FlaskConical,
  History,
  Info,
  MessageSquareText,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  AnalysisResponse,
  AppState,
  ORDERED_SLOTS,
  Resource,
  SLOT_SHORT_LABELS,
  TimetableEntry,
  ValidationResult,
} from '../shared/types';
import {
  analyzeDisruption,
  applyDisruption,
  fetchHealth,
  fetchState,
  resetState,
} from './api';

const QUICK_PROMPTS = [
  'Patil sir is on leave after 11',
  'Lab 2 PCs are down today',
  'Lab 1 is unavailable today',
  'Deshmukh is on leave today',
  'Patil sir is busy',
];

function getResourceName(resources: Resource[], id: string): string {
  return resources.find((r) => r.id === id)?.name ?? id;
}

export default function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [validation, setValidation] = useState<ValidationResult | null>(null);
  const [input, setInput] = useState('');
  const [proposal, setProposal] = useState<AnalysisResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [aiStatus, setAiStatus] = useState<string>('Deterministic');
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  useEffect(() => {
    (async () => {
      try {
        const [{ state: s, validation: v }, health] = await Promise.all([
          fetchState(),
          fetchHealth().catch(() => null),
        ]);
        setState(s);
        setValidation(v);
        if (health?.aiProviders.gemini) {
          setAiStatus('Gemini + Deterministic Guard');
        } else if (health?.aiProviders.groq) {
          setAiStatus('Groq + Deterministic Guard');
        } else {
          setAiStatus('Deterministic NLP (No API Key)');
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Unable to connect to ClassRescue API.');
      }
    })();
  }, []);

  const handleAnalyze = async (messageOverride?: string) => {
    const message = (messageOverride ?? input).trim();
    if (!message) return;
    setError(null);
    setLoading(true);
    try {
      const result = await analyzeDisruption(message);
      setProposal(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to analyze message.');
    } finally {
      setLoading(false);
    }
  };

  const handleApply = async () => {
    if (!proposal || !proposal.disruption || !state) return;
    setError(null);
    setApplying(true);
    try {
      const res = await applyDisruption(
        proposal.rawText,
        proposal.disruption,
        state.version
      );
      setState(res.state);
      setValidation(res.validation);
      setProposal(null);
      setInput('');
      showToast(`Timetable updated to v${res.state.version}. Notices ready to share.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to apply timetable changes.');
    } finally {
      setApplying(false);
    }
  };

  const handleReset = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await resetState();
      setState(res.state);
      setValidation(res.validation);
      setProposal(null);
      setInput('');
      showToast('Reset to original AIgnite 2026 sample timetable.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Reset failed.');
    } finally {
      setLoading(false);
    }
  };

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      showToast('Could not copy automatically — select text manually.');
    }
  };

  // Timetable displayed: preview proposal when active, otherwise committed state
  const displayedTimetable = useMemo(() => {
    if (!state) return [];
    const list = proposal && proposal.status !== 'needs_clarification'
      ? proposal.proposedTimetable
      : state.currentTimetable;
    return [...list].sort((a, b) => {
      const slotDiff = ORDERED_SLOTS.indexOf(a.slot) - ORDERED_SLOTS.indexOf(b.slot);
      if (slotDiff !== 0) return slotDiff;
      return a.className.localeCompare(b.className);
    });
  }, [state, proposal]);

  const isPreviewMode = Boolean(proposal && proposal.status !== 'needs_clarification' && proposal.changes.length > 0);
  const displayedNotices = useMemo(() => {
    if (proposal && proposal.notices.length > 0) return proposal.notices;
    return state?.history[0]?.notices ?? [];
  }, [proposal, state]);

  if (!state) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-sm border border-slate-200 p-6 text-center">
          <CalendarClock className="w-10 h-10 text-indigo-600 mx-auto mb-3" />
          <h1 className="text-xl font-bold text-slate-900">ClassRescue</h1>
          {error ? (
            <p className="mt-2 text-sm text-red-600">{error}</p>
          ) : (
            <p className="mt-2 text-sm text-slate-500">Loading timetable engine...</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Header */}
      <header className="bg-white border-b border-slate-200 sm:sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-sm">
              <CalendarClock className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-slate-900">ClassRescue</h1>
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                  v{state.version}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                AI Timetable Disruption Engine · Local Persistence (Supabase-ready)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-slate-100 text-slate-700">
              <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
              {aiStatus}
            </span>
            {validation?.valid ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                <ShieldCheck className="w-3.5 h-3.5" />
                Zero Clashes Verified
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-red-50 text-red-700 border border-red-200">
                <XCircle className="w-3.5 h-3.5" />
                Clash Detected
              </span>
            )}
            <button
              onClick={handleReset}
              disabled={loading}
              className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reset Sample
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {toast && (
          <div className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-sm z-50 pointer-events-none bg-slate-900 text-white text-sm px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{toast}</span>
          </div>
        )}

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl px-4 py-3 text-sm flex items-start gap-2">
            <XCircle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Disruption Input Card */}
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <MessageSquareText className="w-4 h-4 text-indigo-600" />
              Report Today&apos;s Disruption
            </h2>
            <span className="text-xs text-slate-500">
              Type in plain language — unclear inputs will ask instead of guessing
            </span>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAnalyze();
            }}
            className="flex flex-col sm:flex-row gap-2.5"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder='e.g. "Patil sir is on leave after 11" or "Lab 2 PCs are down today"'
              className="flex-1 rounded-xl border border-slate-300 px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold transition shadow-sm"
            >
              <Send className="w-4 h-4" />
              {loading ? 'Analyzing...' : 'Analyze & Rescue'}
            </button>
          </form>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-400">Try:</span>
            {QUICK_PROMPTS.map((qp) => (
              <button
                key={qp}
                type="button"
                onClick={() => {
                  setInput(qp);
                  handleAnalyze(qp);
                }}
                className="text-xs px-2.5 py-1 rounded-full bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-600 transition border border-transparent hover:border-indigo-200"
              >
                {qp}
              </button>
            ))}
          </div>

          {state.activeDisruptions.length > 0 && (
            <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-500">Active disruptions:</span>
              {state.activeDisruptions.map((d) => (
                <span
                  key={d.id}
                  className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200"
                >
                  <AlertTriangle className="w-3 h-3" />
                  {d.resourceName} unavailable ({d.scopeDescription})
                </span>
              ))}
            </div>
          )}
        </section>

        {/* Proposal / Clarification / Error Analysis Panel */}
        {proposal && (
          <section className="bg-white rounded-2xl border-2 border-indigo-200 shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 bg-indigo-50/70 border-b border-indigo-100 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-indigo-600" />
                <span className="text-sm font-semibold text-indigo-950">
                  {proposal.status === 'needs_clarification'
                    ? 'Clarification Needed'
                    : proposal.status === 'no_solution'
                    ? 'No Valid Solution Found'
                    : proposal.status === 'partial'
                    ? 'Partial Fix Proposed'
                    : proposal.status === 'no_impact'
                    ? 'No Class Affected'
                    : 'Proposed Rescue Plan (Preview)'}
                </span>
                <span className="text-[11px] uppercase tracking-wider font-semibold px-2 py-0.5 rounded bg-white text-slate-600 border border-slate-200 whitespace-nowrap">
                  Parser: {proposal.parserSource}
                </span>
              </div>

              {proposal.status !== 'needs_clarification' && (
                <span className="text-xs font-medium text-indigo-800">
                  Disruption Score: <strong>{proposal.disruptionScore}</strong>
                </span>
              )}
            </div>

            <div className="p-5 space-y-4">
              {proposal.status === 'needs_clarification' ? (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3">
                  <Info className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-semibold text-amber-900">
                      I didn&apos;t guess — please clarify:
                    </p>
                    <p className="text-sm text-amber-800 mt-1">{proposal.clarificationQuestion}</p>
                  </div>
                </div>
              ) : (
                <>
                  <p className="text-sm text-slate-800 font-medium">{proposal.summary}</p>

                  {/* Broken prior fix alert */}
                  {proposal.brokenPriorFixes.length > 0 && (
                    <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 space-y-1.5">
                      <p className="text-xs font-bold uppercase tracking-wide text-amber-900 flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4" />
                        Earlier Fix Invalidated
                      </p>
                      {proposal.brokenPriorFixes.map((msg, i) => (
                        <p key={i} className="text-sm text-amber-900">
                          {msg}
                        </p>
                      ))}
                    </div>
                  )}

                  {/* Change cards */}
                  {proposal.changes.length > 0 && (
                    <div className="space-y-3">
                      {proposal.changes.map((ch) => (
                        <div
                          key={ch.entryId}
                          className={`rounded-xl border p-4 ${
                            ch.kind === 'unresolvable'
                              ? 'bg-red-50 border-red-200'
                              : ch.wasPriorFixBroken
                              ? 'bg-amber-50/60 border-amber-200'
                              : 'bg-emerald-50/50 border-emerald-200'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-sm text-slate-900">
                                {ch.className} — {ch.subject}
                              </span>
                              <span
                                className={`text-[11px] font-semibold uppercase px-2 py-0.5 rounded-full ${
                                  ch.kind === 'unresolvable'
                                    ? 'bg-red-100 text-red-800'
                                    : ch.kind === 'repair'
                                    ? 'bg-amber-100 text-amber-800'
                                    : ch.kind === 'time_shift'
                                    ? 'bg-sky-100 text-sky-800'
                                    : 'bg-emerald-100 text-emerald-800'
                                }`}
                              >
                                {ch.kind.replace(/_/g, ' ')}
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm my-2">
                            <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 line-through text-slate-500">
                              {SLOT_SHORT_LABELS[ch.before.slot]} ·{' '}
                              {getResourceName(state.resources, ch.before.teacherId)} ·{' '}
                              {getResourceName(state.resources, ch.before.roomId)}
                            </span>
                            <ArrowRight className="w-4 h-4 text-slate-400" />
                            {ch.after ? (
                              <span className="px-2.5 py-1 rounded-lg bg-white border border-emerald-300 font-semibold text-emerald-900">
                                {SLOT_SHORT_LABELS[ch.after.slot]} ·{' '}
                                {getResourceName(state.resources, ch.after.teacherId)} ·{' '}
                                {getResourceName(state.resources, ch.after.roomId)}
                              </span>
                            ) : (
                              <span className="px-2.5 py-1 rounded-lg bg-red-100 border border-red-300 font-semibold text-red-900">
                                NO FREE REPLACEMENT — UNRESOLVED
                              </span>
                            )}
                          </div>

                          <p className="text-xs text-slate-700">
                            <strong>Reason:</strong> {ch.reason}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Recovery suggestions when unresolvable */}
                  {proposal.unresolvableDetails.length > 0 && (
                    <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
                      <p className="text-xs font-bold uppercase tracking-wide text-slate-700">
                        Recovery Alternatives (No Fake Resource Invented)
                      </p>
                      {proposal.unresolvableDetails.map((u) => (
                        <div key={u.entryId} className="text-xs text-slate-700 space-y-1">
                          <p className="font-semibold text-red-800">
                            {u.className} {u.subject} ({SLOT_SHORT_LABELS[u.slot]}):
                          </p>
                          <ul className="list-disc list-inside space-y-0.5 pl-1">
                            {u.suggestions.map((s, idx) => (
                              <li key={idx}>{s}</li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Validation Check Summary */}
                  <div className="bg-slate-50 rounded-xl border border-slate-200 p-3.5">
                    <p className="text-xs font-semibold text-slate-700 mb-2 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-600" />
                      Independent Deterministic Validation:{' '}
                      <span className={proposal.validation.valid ? 'text-emerald-700' : 'text-red-700'}>
                        {proposal.validation.valid ? 'PASSED' : 'FAILED'}
                      </span>
                    </p>
                    {proposal.validation.valid ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px] text-slate-600">
                        {proposal.validation.checkedRules.map((rule) => (
                          <div key={rule} className="flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span>{rule}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <ul className="list-disc list-inside text-xs text-red-700">
                        {proposal.validation.errors.map((err, i) => (
                          <li key={i}>{err}</li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => setProposal(null)}
                      className="w-full sm:w-auto px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 transition text-center"
                    >
                      Discard Preview
                    </button>
                    <button
                      type="button"
                      disabled={!proposal.canApply || applying}
                      onClick={handleApply}
                      className="w-full sm:w-auto px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-semibold transition shadow-sm flex items-center justify-center gap-1.5"
                    >
                      <Check className="w-4 h-4" />
                      {applying
                        ? 'Applying...'
                        : proposal.status === 'no_impact'
                        ? 'Record Disruption'
                        : proposal.status === 'no_solution'
                        ? 'Commit Status & Notice'
                        : 'Approve & Update Timetable'}
                    </button>
                  </div>
                </>
              )}
            </div>
          </section>
        )}

        {/* Main Two-Column Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Timetable Table (2/3 width) */}
          <section className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Today&apos;s Timetable {isPreviewMode && <span className="text-indigo-600">(Preview)</span>}
                </h2>
                <p className="text-xs text-slate-500">
                  Changed, repaired, and unresolvable sessions are highlighted for instant scanning
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px] font-medium">
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">Modified</span>
                <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">Repaired</span>
                <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-800">No Solution</span>
              </div>
            </div>

            {/* Mobile Card List (no horizontal overflow) */}
            <div className="sm:hidden divide-y divide-slate-100">
              {displayedTimetable.map((entry: TimetableEntry) => {
                const slotChanged = entry.slot !== entry.originalSlot;
                const teacherChanged = entry.teacherId !== entry.originalTeacherId;
                const roomChanged = entry.roomId !== entry.originalRoomId;
                const cardBg =
                  entry.status === 'unresolvable'
                    ? 'bg-red-50'
                    : entry.status === 'repaired'
                    ? 'bg-amber-50'
                    : entry.status === 'modified'
                    ? 'bg-emerald-50/70'
                    : 'bg-white';

                return (
                  <div key={entry.id} className={`${cardBg} p-4 space-y-2.5`}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">
                            {SLOT_SHORT_LABELS[entry.slot]}
                          </span>
                          <span className="text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                            {entry.className}
                          </span>
                        </div>
                        {slotChanged && (
                          <div className="text-[11px] line-through text-slate-400 mt-0.5">
                            was {SLOT_SHORT_LABELS[entry.originalSlot]}
                          </div>
                        )}
                      </div>
                      <div>
                        {entry.status === 'unchanged' && (
                          <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                            Original
                          </span>
                        )}
                        {entry.status === 'modified' && (
                          <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                            Updated
                          </span>
                        )}
                        {entry.status === 'repaired' && (
                          <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                            Repaired
                          </span>
                        )}
                        {entry.status === 'unresolvable' && (
                          <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-red-100 text-red-800">
                            Unresolved
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                      {entry.requiresLab && (
                        <FlaskConical className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                      )}
                      <span>{entry.subject}</span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-lg bg-white/80 border border-slate-200/80 px-2.5 py-1.5">
                        <div className="text-[10px] uppercase tracking-wide text-slate-400">
                          Faculty
                        </div>
                        <div className={teacherChanged ? 'font-bold text-emerald-800' : 'font-medium text-slate-800'}>
                          {entry.status === 'unresolvable'
                            ? '—'
                            : getResourceName(state.resources, entry.teacherId)}
                        </div>
                        {teacherChanged && entry.status !== 'unresolvable' && (
                          <div className="text-[10px] line-through text-slate-400">
                            was {getResourceName(state.resources, entry.originalTeacherId)}
                          </div>
                        )}
                      </div>
                      <div className="rounded-lg bg-white/80 border border-slate-200/80 px-2.5 py-1.5">
                        <div className="text-[10px] uppercase tracking-wide text-slate-400">
                          Room
                        </div>
                        <div className={roomChanged ? 'font-bold text-emerald-800' : 'font-medium text-slate-800'}>
                          {entry.status === 'unresolvable'
                            ? '—'
                            : getResourceName(state.resources, entry.roomId)}
                        </div>
                        {roomChanged && entry.status !== 'unresolvable' && (
                          <div className="text-[10px] line-through text-slate-400">
                            was {getResourceName(state.resources, entry.originalRoomId)}
                          </div>
                        )}
                      </div>
                    </div>

                    {entry.changeReason && (
                      <p className="text-xs text-slate-600 leading-relaxed">
                        {entry.changeReason}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Time</th>
                    <th className="px-4 py-3 font-semibold">Class</th>
                    <th className="px-4 py-3 font-semibold">Subject</th>
                    <th className="px-4 py-3 font-semibold">Faculty</th>
                    <th className="px-4 py-3 font-semibold">Room</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {displayedTimetable.map((entry: TimetableEntry) => {
                    const slotChanged = entry.slot !== entry.originalSlot;
                    const teacherChanged = entry.teacherId !== entry.originalTeacherId;
                    const roomChanged = entry.roomId !== entry.originalRoomId;
                    const rowClass =
                      entry.status === 'unresolvable'
                        ? 'bg-red-50'
                        : entry.status === 'repaired'
                        ? 'bg-amber-50'
                        : entry.status === 'modified'
                        ? 'bg-emerald-50/70'
                        : 'hover:bg-slate-50/60';

                    return (
                      <tr key={entry.id} className={rowClass}>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="font-semibold text-slate-900">
                            {SLOT_SHORT_LABELS[entry.slot]}
                          </div>
                          {slotChanged && (
                            <div className="text-[11px] line-through text-slate-400">
                              was {SLOT_SHORT_LABELS[entry.originalSlot]}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-800 whitespace-nowrap">
                          {entry.className}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5 font-medium text-slate-900">
                            {entry.requiresLab && (
                              <FlaskConical className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                            )}
                            <span>{entry.subject}</span>
                          </div>
                          {entry.changeReason && (
                            <p className="text-[11px] text-slate-600 mt-0.5 max-w-xs">
                              {entry.changeReason}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className={teacherChanged ? 'font-bold text-emerald-800' : 'text-slate-700'}>
                            {entry.status === 'unresolvable'
                              ? '—'
                              : getResourceName(state.resources, entry.teacherId)}
                          </div>
                          {teacherChanged && entry.status !== 'unresolvable' && (
                            <div className="text-[11px] line-through text-slate-400">
                              was {getResourceName(state.resources, entry.originalTeacherId)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className={roomChanged ? 'font-bold text-emerald-800' : 'text-slate-700'}>
                            {entry.status === 'unresolvable'
                              ? '—'
                              : getResourceName(state.resources, entry.roomId)}
                          </div>
                          {roomChanged && entry.status !== 'unresolvable' && (
                            <div className="text-[11px] line-through text-slate-400">
                              was {getResourceName(state.resources, entry.originalRoomId)}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {entry.status === 'unchanged' && (
                            <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                              Original
                            </span>
                          )}
                          {entry.status === 'modified' && (
                            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                              Updated
                            </span>
                          )}
                          {entry.status === 'repaired' && (
                            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                              Repaired
                            </span>
                          )}
                          {entry.status === 'unresolvable' && (
                            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-red-100 text-red-800">
                              Unresolved
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Right Column: Student Notices + Availability */}
          <div className="space-y-6">
            {/* Student Notice Box */}
            <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-bold text-slate-900">Student Group Notices</h2>
                {displayedNotices.length > 1 && (
                  <button
                    onClick={() =>
                      copyText(displayedNotices.map((n) => n.text).join('\n'), 'all-notices')
                    }
                    className="text-xs font-medium text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1"
                  >
                    <ClipboardCopy className="w-3.5 h-3.5" />
                    {copiedId === 'all-notices' ? 'Copied!' : 'Copy all'}
                  </button>
                )}
              </div>

              {displayedNotices.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Short WhatsApp-ready student notices will appear here once a disruption is analyzed or applied.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {displayedNotices.map((notice, idx) => {
                    const key = `notice-${idx}`;
                    return (
                      <div
                        key={key}
                        className={`rounded-xl border p-3 text-xs leading-relaxed ${
                          notice.type === 'unresolvable'
                            ? 'bg-red-50 border-red-200 text-red-900'
                            : notice.type === 'moved'
                            ? 'bg-sky-50 border-sky-200 text-sky-900'
                            : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        }`}
                      >
                        <p>{notice.text}</p>
                        <div className="mt-2 flex justify-end">
                          <button
                            onClick={() => copyText(notice.text, key)}
                            className="inline-flex items-center gap-1 font-semibold px-2 py-1 rounded-md bg-white/80 hover:bg-white border border-current/15 transition"
                          >
                            {copiedId === key ? (
                              <>
                                <Check className="w-3 h-3" /> Copied
                              </>
                            ) : (
                              <>
                                <ClipboardCopy className="w-3 h-3" /> Copy
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Availability Reference Matrix */}
            <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
              <h2 className="text-sm font-bold text-slate-900 mb-1">Free Periods Table</h2>
              <p className="text-[11px] text-slate-500 mb-3">
                Resources are strictly free <strong>only</strong> during periods listed here (PDF rule).
              </p>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-slate-500 border-b border-slate-200">
                      <th className="py-1.5 text-left font-semibold">Resource</th>
                      {ORDERED_SLOTS.map((slot) => (
                        <th key={slot} className="py-1.5 text-center font-semibold">
                          {SLOT_SHORT_LABELS[slot]}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {state.resources
                      .filter((r) =>
                        state.freeAvailability.some((a) => a.resourceId === r.id)
                      )
                      .map((r) => (
                        <tr key={r.id}>
                          <td className="py-2 font-medium text-slate-800 whitespace-nowrap">
                            {r.name}
                            {r.roomKind === 'lab' && (
                              <span className="ml-1 text-[10px] px-1.5 py-0.5 rounded bg-sky-100 text-sky-700">
                                Lab
                              </span>
                            )}
                          </td>
                          {ORDERED_SLOTS.map((slot) => {
                            const listedFree = state.freeAvailability.some(
                              (a) => a.resourceId === r.id && a.slot === slot
                            );
                            const disrupted = state.activeDisruptions.some(
                              (d) => d.resourceId === r.id && d.affectedSlots.includes(slot)
                            );
                            const occupiedBy = state.currentTimetable.find(
                              (e) =>
                                e.status !== 'unresolvable' &&
                                e.slot === slot &&
                                (e.teacherId === r.id || e.roomId === r.id)
                            );

                            return (
                              <td key={slot} className="py-2 text-center">
                                {disrupted ? (
                                  <span className="inline-block px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-semibold text-[10px]">
                                    Out
                                  </span>
                                ) : occupiedBy ? (
                                  <span
                                    title={`${occupiedBy.className} ${occupiedBy.subject}`}
                                    className="inline-block px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px]"
                                  >
                                    Used
                                  </span>
                                ) : listedFree ? (
                                  <span className="inline-block px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 font-semibold text-[10px]">
                                    Free
                                  </span>
                                ) : (
                                  <span className="text-slate-300">—</span>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>

        {/* Audit History */}
        {state.history.length > 0 && (
          <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2 mb-3">
              <History className="w-4 h-4 text-slate-500" />
              Change Log &amp; Audit Trail
            </h2>
            <div className="space-y-3">
              {state.history.map((log) => (
                <div
                  key={log.id}
                  className="border border-slate-200 rounded-xl p-3.5 text-xs bg-slate-50/50"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                    <span className="font-bold text-slate-900">
                      v{log.version} — &ldquo;{log.rawText}&rdquo;
                    </span>
                    <span className="text-slate-500">
                      {new Date(log.timestamp).toLocaleTimeString()} · Score {log.disruptionScore}
                    </span>
                  </div>
                  <p className="text-slate-700">{log.summary}</p>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
