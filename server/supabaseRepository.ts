import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { createInitialState } from '../shared/sampleData.js';
import {
  AppState,
  ChaosStore,
  ChangeLogEntry,
  Disruption,
  Resource,
  TimeSlot,
  TimetableEntry,
} from '../shared/types.js';
import { StateRepository } from './storage.js';

/**
 * Server-side Supabase PostgreSQL Repository.
 * Uses SUPABASE_SERVICE_ROLE_KEY strictly on the backend — NEVER exposed to frontend.
 */
export class SupabaseRepository implements StateRepository {
  private client: SupabaseClient;
  readonly mode = 'supabase' as const;

  constructor(url: string, serviceRoleKey: string) {
    this.client = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  async load(): Promise<AppState> {
    const [resourcesRes, availRes, ttRes, disRes, logRes, metaRes] = await Promise.all([
      this.client.from('resources').select('*'),
      this.client.from('availability').select('*'),
      this.client.from('timetable_entries').select('*'),
      this.client.from('disruptions').select('*').eq('active', true),
      this.client.from('change_logs').select('*').order('version', { ascending: false }).limit(50),
      this.client.from('system_meta').select('*').eq('key', 'current_version').maybeSingle(),
    ]);

    if (resourcesRes.error) throw new Error(`Supabase resources error: ${resourcesRes.error.message}`);
    if (availRes.error) throw new Error(`Supabase availability error: ${availRes.error.message}`);
    if (ttRes.error) throw new Error(`Supabase timetable_entries error: ${ttRes.error.message}`);
    if (disRes.error) throw new Error(`Supabase disruptions error: ${disRes.error.message}`);
    if (logRes.error) throw new Error(`Supabase change_logs error: ${logRes.error.message}`);

    if (!resourcesRes.data?.length) {
      const initial = createInitialState();
      await this.save(initial);
      return initial;
    }

    const resources: Resource[] = resourcesRes.data.map((r) => ({
      id: r.id,
      name: r.name,
      aliases: Array.isArray(r.aliases) ? r.aliases : [],
      type: r.type,
      roomKind: r.room_kind ?? undefined,
      preferredSubjects: Array.isArray(r.preferred_subjects) ? r.preferred_subjects : [],
    }));

    const freeAvailability = availRes.data.map((a) => ({
      resourceId: a.resource_id as string,
      slot: a.slot as TimeSlot,
    }));

    const currentTimetable: TimetableEntry[] = ttRes.data.map((t) => ({
      id: t.id,
      slot: t.slot as TimeSlot,
      className: t.class_name,
      subject: t.subject,
      teacherId: t.teacher_id,
      roomId: t.room_id,
      requiresLab: Boolean(t.requires_lab),
      originalSlot: t.original_slot as TimeSlot,
      originalTeacherId: t.original_teacher_id,
      originalRoomId: t.original_room_id,
      status: t.status,
      changeReason: t.change_reason ?? undefined,
      lastModifiedByDisruptionId: t.last_modified_by_disruption_id ?? undefined,
    }));

    const activeDisruptions: Disruption[] = disRes.data.map((d) => ({
      id: d.id,
      rawText: d.raw_text,
      resourceId: d.resource_id,
      resourceName: d.resource_name,
      resourceType: d.resource_type,
      affectedSlots: Array.isArray(d.affected_slots) ? d.affected_slots : [],
      scopeDescription: d.scope_description,
      createdAt: d.created_at,
      parserSource: d.parser_source === 'gemini' || d.parser_source === 'groq' ? d.parser_source : 'deterministic',
    }));

    const history: ChangeLogEntry[] = logRes.data.map((l) => ({
      id: l.id,
      version: l.version,
      timestamp: l.created_at,
      rawText: l.raw_text,
      disruption:
        activeDisruptions.find((d) => d.id === l.disruption_id) ?? {
          id: l.disruption_id ?? l.id,
          rawText: l.raw_text,
          resourceId: 'unknown',
          resourceName: 'Unknown',
          resourceType: 'teacher',
          affectedSlots: [],
          scopeDescription: '',
          createdAt: l.created_at,
          parserSource: 'deterministic',
        },
      summary: l.summary,
      disruptionScore: l.disruption_score,
      changes: Array.isArray(l.changes) ? l.changes : [],
      notices: [],
      brokenPriorFixes: Array.isArray(l.broken_prior_fixes) ? l.broken_prior_fixes : [],
      status: l.status,
      strategy: l.strategy ?? 'balanced',
    }));

    const version = Number(metaRes.data?.value ?? 1) || 1;
    const initial = createInitialState();

    return {
      version,
      slots: initial.slots,
      resources,
      freeAvailability,
      baseTimetable: initial.baseTimetable,
      currentTimetable,
      activeDisruptions,
      history,
      updatedAt: new Date().toISOString(),
    };
  }

  async save(state: AppState): Promise<void> {
    // 1. Sync resources (teachers, classrooms, labs)
    if (state.resources.length > 0) {
      const resourceRows = state.resources.map((r) => ({
        id: r.id,
        name: r.name,
        aliases: r.aliases ?? [],
        type: r.type,
        room_kind: r.type === 'room' ? (r.roomKind ?? 'classroom') : null,
        preferred_subjects: r.preferredSubjects ?? [],
      }));
      const resUpsert = await this.client.from('resources').upsert(resourceRows);
      if (resUpsert.error) throw new Error(`Supabase resources save error: ${resUpsert.error.message}`);
    }

    // 2. Ensure version snapshot exists (FK target for timetable_entries)
    const verRes = await this.client.from('timetable_versions').upsert({
      version: state.version,
      snapshot: state.currentTimetable,
      is_baseline: state.version === 1,
      summary: state.history[0]?.summary ?? 'Timetable snapshot',
      created_by: 'server',
    });
    if (verRes.error) throw new Error(`Supabase version save error: ${verRes.error.message}`);

    // 3. Sync timetable_entries (upsert current + remove deleted rows)
    const existingTt = await this.client.from('timetable_entries').select('id');
    const keepTtIds = new Set(state.currentTimetable.map((t) => t.id));
    const removedTtIds = (existingTt.data ?? [])
      .map((row) => row.id as string)
      .filter((id) => !keepTtIds.has(id));
    if (removedTtIds.length > 0) {
      await this.client.from('timetable_entries').delete().in('id', removedTtIds);
    }

    if (state.currentTimetable.length > 0) {
      const ttRows = state.currentTimetable.map((t) => ({
        id: t.id,
        slot: t.slot,
        class_name: t.className,
        subject: t.subject,
        teacher_id: t.teacherId,
        room_id: t.roomId,
        requires_lab: t.requiresLab,
        original_slot: t.originalSlot,
        original_teacher_id: t.originalTeacherId,
        original_room_id: t.originalRoomId,
        status: t.status,
        change_reason: t.changeReason ?? null,
        last_modified_by_disruption_id: t.lastModifiedByDisruptionId ?? null,
        version: state.version,
        updated_at: new Date().toISOString(),
      }));
      const ttRes = await this.client.from('timetable_entries').upsert(ttRows);
      if (ttRes.error) throw new Error(`Supabase timetable save error: ${ttRes.error.message}`);
    }

    // 4. Sync availability table explicitly (PDF strict rule)
    const availDel = await this.client.from('availability').delete().neq('slot', '__none__');
    if (availDel.error) throw new Error(`Supabase availability clear error: ${availDel.error.message}`);
    if (state.freeAvailability.length > 0) {
      const availRows = state.freeAvailability.map((a) => ({
        resource_id: a.resourceId,
        slot: a.slot,
      }));
      const availIns = await this.client.from('availability').insert(availRows);
      if (availIns.error) throw new Error(`Supabase availability save error: ${availIns.error.message}`);
    }

    // 5. Sync active disruptions & remove deleted resources safely
    if (state.activeDisruptions.length > 0) {
      const disRows = state.activeDisruptions.map((d) => ({
        id: d.id,
        raw_text: d.rawText,
        resource_id: d.resourceId,
        resource_name: d.resourceName,
        resource_type: d.resourceType,
        affected_slots: d.affectedSlots,
        scope_description: d.scopeDescription,
        parser_source: d.parserSource,
        active: true,
        applied_version: state.version,
        created_at: d.createdAt,
      }));
      const disRes = await this.client.from('disruptions').upsert(disRows);
      if (disRes.error) throw new Error(`Supabase disruptions save error: ${disRes.error.message}`);
    }

    // Remove deleted resources no longer referenced by timetable/availability
    const existingRes = await this.client.from('resources').select('id');
    const keepResIds = new Set(state.resources.map((r) => r.id));
    const removedResIds = (existingRes.data ?? [])
      .map((row) => row.id as string)
      .filter((id) => !keepResIds.has(id));
    if (removedResIds.length > 0) {
      await this.client.from('resources').delete().in('id', removedResIds);
    }

    const latestLog = state.history[0];
    if (latestLog) {
      const logRes = await this.client.from('change_logs').upsert({
        id: latestLog.id,
        version: latestLog.version,
        disruption_id: latestLog.disruption?.id ?? null,
        raw_text: latestLog.rawText,
        status: latestLog.status,
        strategy: latestLog.strategy ?? 'balanced',
        summary: latestLog.summary,
        disruption_score: latestLog.disruptionScore,
        changes: latestLog.changes,
        broken_prior_fixes: latestLog.brokenPriorFixes,
        created_at: latestLog.timestamp,
      });
      if (logRes.error) throw new Error(`Supabase change_log save error: ${logRes.error.message}`);

      if (latestLog.notices.length > 0) {
        const noticeRows = latestLog.notices.map((n) => ({
          change_log_id: latestLog.id,
          class_name: n.className,
          subject: n.subject,
          original_slot: n.originalSlot,
          new_slot: n.newSlot,
          notice_type: n.type,
          message_text: n.text,
        }));
        await this.client.from('notifications').insert(noticeRows);
      }
    }

    await this.client.from('system_meta').upsert({
      key: 'current_version',
      value: state.version,
      updated_at: new Date().toISOString(),
    });
  }

  async reset(): Promise<AppState> {
    await this.client.from('disruptions').update({ active: false }).eq('active', true);
    const initial = createInitialState();
    await this.save(initial);
    return initial;
  }

  async loadChaos(): Promise<ChaosStore> {
    const [scenariosRes, jobsRes, resultsRes] = await Promise.all([
      this.client.from('chaos_scenarios').select('*, scenario_events(*)').order('created_at', { ascending: false }).limit(200),
      this.client.from('simulation_runs').select('*').order('created_at', { ascending: false }).limit(100),
      this.client.from('simulation_results').select('*').order('created_at', { ascending: false }).limit(500),
    ]);

    if (scenariosRes.error || jobsRes.error || resultsRes.error) {
      return { scenarios: [], jobs: [], results: [], adversarialReports: [], optimizerRuns: [] };
    }

    return {
      scenarios: (scenariosRes.data ?? []).map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description,
        source: s.source,
        seed: s.seed ?? undefined,
        baselineVersion: s.baseline_version,
        severity: s.severity,
        events: Array.isArray(s.scenario_events)
          ? s.scenario_events.map((e: Record<string, unknown>) => ({
              resourceId: String(e.resource_id),
              resourceName: String(e.resource_name),
              resourceType: e.resource_type as 'teacher' | 'room',
              affectedSlots: Array.isArray(e.affected_slots) ? (e.affected_slots as TimeSlot[]) : [],
              category: e.category as 'faculty_absence' | 'room_unavailability' | 'lab_failure',
              label: String(e.label),
            }))
          : [],
        config: (s.config as Record<string, unknown>) ?? {},
        createdAt: s.created_at,
      })),
      jobs: (jobsRes.data ?? []).map((j) => ({
        id: j.id,
        name: j.name,
        kind: j.kind,
        status: j.status,
        seed: j.seed ?? undefined,
        baselineVersion: j.baseline_version,
        strategy: j.strategy,
        totalScenarios: j.total_scenarios,
        completedScenarios: j.completed_scenarios,
        config: (j.config as Record<string, unknown>) ?? {},
        summary: (j.summary as Record<string, unknown>) ?? undefined,
        errorMessage: j.error_message ?? undefined,
        startedAt: j.started_at ?? undefined,
        completedAt: j.completed_at ?? undefined,
        createdAt: j.created_at,
      })),
      results: (resultsRes.data ?? []).map((r) => ({
        id: r.id,
        runId: r.run_id,
        scenarioId: r.scenario_id,
        scenarioName: String((r.details as Record<string, unknown>)?.scenarioName ?? r.scenario_id),
        severity: Number((r.details as Record<string, unknown>)?.severity ?? 1),
        seed: (r.details as Record<string, unknown>)?.seed as number | undefined,
        events: Array.isArray((r.details as Record<string, unknown>)?.events)
          ? ((r.details as Record<string, unknown>).events as [])
          : [],
        outcome: r.outcome,
        validationPassed: Boolean(r.validation_passed),
        affectedSessions: r.affected_sessions,
        recoveredSessions: r.recovered_sessions,
        unresolvedSessions: r.unresolved_sessions,
        recoveryCost: r.recovery_cost,
        timetableChanges: r.timetable_changes,
        executionMs: r.execution_ms,
        strategy: r.strategy,
        changes: Array.isArray((r.details as Record<string, unknown>)?.changes)
          ? ((r.details as Record<string, unknown>).changes as [])
          : [],
        unresolvableDetails: Array.isArray((r.details as Record<string, unknown>)?.unresolvableDetails)
          ? ((r.details as Record<string, unknown>).unresolvableDetails as [])
          : [],
        notices: Array.isArray((r.details as Record<string, unknown>)?.notices)
          ? ((r.details as Record<string, unknown>).notices as [])
          : [],
        summary: String((r.details as Record<string, unknown>)?.summary ?? ''),
        createdAt: r.created_at,
      })),
      adversarialReports: [],
      optimizerRuns: [],
    };
  }

  async saveChaos(store: ChaosStore): Promise<void> {
    // Save parent rows first (chaos_scenarios & simulation_runs) so FK inserts for results always succeed
    const scenariosToSave = store.scenarios.slice(0, 150);
    if (scenariosToSave.length > 0) {
      const sRes = await this.client.from('chaos_scenarios').upsert(
        scenariosToSave.map((s) => ({
          id: s.id,
          name: s.name,
          description: s.description,
          source: s.source,
          seed: s.seed ?? null,
          baseline_version: s.baselineVersion,
          severity: s.severity,
          config: s.config,
          created_at: s.createdAt,
        }))
      );
      if (sRes.error) {
        console.error('Supabase chaos_scenarios upsert error:', sRes.error.message);
      }
    }

    const jobsToSave = store.jobs.slice(0, 80);
    if (jobsToSave.length > 0) {
      const jRes = await this.client.from('simulation_runs').upsert(
        jobsToSave.map((j) => ({
          id: j.id,
          name: j.name,
          kind: j.kind,
          status: j.status,
          seed: j.seed ?? null,
          baseline_version: j.baselineVersion,
          strategy: j.strategy,
          total_scenarios: j.totalScenarios,
          completed_scenarios: j.completedScenarios,
          config: j.config,
          summary: j.summary ?? null,
          error_message: j.errorMessage ?? null,
          started_at: j.startedAt ?? null,
          completed_at: j.completedAt ?? null,
          created_at: j.createdAt,
        }))
      );
      if (jRes.error) {
        console.error('Supabase simulation_runs upsert error:', jRes.error.message);
      }
    }

    const savedScenarioIds = new Set(scenariosToSave.map((s) => s.id));
    const savedRunIds = new Set(jobsToSave.map((j) => j.id));
    const resultsToSave = store.results
      .slice(0, 150)
      .filter((r) => savedScenarioIds.has(r.scenarioId) && savedRunIds.has(r.runId));

    if (resultsToSave.length > 0) {
      const rRes = await this.client.from('simulation_results').upsert(
        resultsToSave.map((r) => ({
          id: r.id,
          run_id: r.runId,
          scenario_id: r.scenarioId,
          outcome: r.outcome,
          validation_passed: r.validationPassed,
          affected_sessions: r.affectedSessions,
          recovered_sessions: r.recoveredSessions,
          unresolved_sessions: r.unresolvedSessions,
          recovery_cost: r.recoveryCost,
          timetable_changes: r.timetableChanges,
          execution_ms: r.executionMs,
          strategy: r.strategy,
          details: {
            scenarioName: r.scenarioName,
            severity: r.severity,
            seed: r.seed,
            events: r.events,
            changes: r.changes,
            unresolvableDetails: r.unresolvableDetails,
            notices: r.notices,
            summary: r.summary,
          },
          created_at: r.createdAt,
        }))
      );
      if (rRes.error) {
        console.error('Supabase simulation_results upsert error:', rRes.error.message);
      }
    }
  }
}
