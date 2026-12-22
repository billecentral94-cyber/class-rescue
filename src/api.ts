import { AnalysisResponse, AppState, Disruption, ValidationResult } from '../shared/types';

export interface StatePayload {
  state: AppState;
  validation: ValidationResult;
}

export async function fetchHealth(): Promise<{
  ok: boolean;
  storage: string;
  aiProviders: { gemini: boolean; groq: boolean; deterministicFallback: boolean };
}> {
  const res = await fetch('/api/health');
  if (!res.ok) throw new Error('Backend server is unreachable.');
  return res.json();
}

export async function fetchState(): Promise<StatePayload> {
  const res = await fetch('/api/state');
  if (!res.ok) throw new Error('Failed to load timetable state.');
  return res.json();
}

export async function analyzeDisruption(message: string): Promise<AnalysisResponse> {
  const res = await fetch('/api/disrupt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to analyze disruption.');
  return data;
}

export async function applyDisruption(
  rawText: string,
  disruption: Disruption,
  expectedVersion: number
): Promise<{ state: AppState; applied: AnalysisResponse; validation: ValidationResult }> {
  const res = await fetch('/api/apply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rawText, disruption, expectedVersion }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to apply timetable changes.');
  return data;
}

export async function resetState(): Promise<StatePayload> {
  const res = await fetch('/api/reset', { method: 'POST' });
  if (!res.ok) throw new Error('Failed to reset timetable.');
  return res.json();
}
