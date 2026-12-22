-- ClassRescue X — Complete Supabase PostgreSQL Schema
-- Covers all core scheduling, versioning, audit, chaos simulation, and analytics tables.
-- Run via Supabase CLI (`supabase db push`) or Supabase SQL Editor.

create extension if not exists "pgcrypto";

-- 1. resources (teachers + classrooms + labs)
create table if not exists public.resources (
  id text primary key,
  name text not null,
  aliases jsonb not null default '[]'::jsonb,
  type text not null check (type in ('teacher', 'room')),
  room_kind text check (room_kind is null or room_kind in ('classroom', 'lab')),
  preferred_subjects jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  constraint room_kind_consistency check (
    (type = 'teacher' and room_kind is null) or
    (type = 'room' and room_kind is not null)
  )
);

-- 2. subjects (explicit catalog for metadata & lab requirement)
create table if not exists public.subjects (
  id text primary key,
  name text not null unique,
  requires_lab boolean not null default false,
  created_at timestamptz not null default now()
);

-- 3. availability (STRICT PDF rule: resource is free ONLY in rows present here)
create table if not exists public.availability (
  id uuid primary key default gen_random_uuid(),
  resource_id text not null references public.resources(id) on delete cascade,
  slot text not null check (slot in ('10-11', '11-12', '12-1')),
  unique (resource_id, slot)
);
create index if not exists idx_availability_slot on public.availability(slot);

-- 4. timetable_versions (immutable snapshots + optimistic concurrency head)
create table if not exists public.timetable_versions (
  version integer primary key check (version >= 1),
  snapshot jsonb not null,
  is_baseline boolean not null default false,
  summary text not null default '',
  created_by text not null default 'system',
  created_at timestamptz not null default now()
);

-- 5. timetable_entries (active committed timetable state)
create table if not exists public.timetable_entries (
  id text primary key,
  slot text not null check (slot in ('10-11', '11-12', '12-1')),
  class_name text not null,
  subject text not null,
  subject_id text references public.subjects(id) on delete set null,
  teacher_id text not null references public.resources(id),
  room_id text not null references public.resources(id),
  requires_lab boolean not null default false,
  original_slot text not null check (original_slot in ('10-11', '11-12', '12-1')),
  original_teacher_id text not null references public.resources(id),
  original_room_id text not null references public.resources(id),
  status text not null check (status in ('unchanged', 'modified', 'repaired', 'unresolvable')),
  change_reason text,
  last_modified_by_disruption_id text,
  version integer not null default 1 references public.timetable_versions(version),
  updated_at timestamptz not null default now()
);
create index if not exists idx_tt_slot on public.timetable_entries(slot);
create index if not exists idx_tt_teacher_slot on public.timetable_entries(teacher_id, slot);
create index if not exists idx_tt_room_slot on public.timetable_entries(room_id, slot);
create index if not exists idx_tt_class_slot on public.timetable_entries(class_name, slot);

-- 6. disruptions (active persisted disruptions enforced on all future solves)
create table if not exists public.disruptions (
  id text primary key,
  raw_text text not null,
  resource_id text not null references public.resources(id),
  resource_name text not null,
  resource_type text not null check (resource_type in ('teacher', 'room')),
  affected_slots jsonb not null,
  scope_description text not null,
  parser_source text not null check (parser_source in ('gemini', 'groq', 'deterministic', 'manual', 'chaos')),
  active boolean not null default true,
  applied_version integer references public.timetable_versions(version),
  created_at timestamptz not null default now()
);
create index if not exists idx_disruptions_active on public.disruptions(active);

-- 7. change_logs (complete audit trail per version)
create table if not exists public.change_logs (
  id text primary key,
  version integer not null references public.timetable_versions(version) on delete cascade,
  disruption_id text references public.disruptions(id) on delete set null,
  raw_text text not null,
  status text not null check (status in ('needs_clarification', 'no_impact', 'proposed', 'partial', 'no_solution')),
  strategy text not null default 'balanced',
  summary text not null,
  disruption_score integer not null default 0,
  changes jsonb not null default '[]'::jsonb,
  broken_prior_fixes jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_change_logs_version on public.change_logs(version desc);

-- 8. notifications (student group notices linked to committed changes)
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  change_log_id text references public.change_logs(id) on delete cascade,
  class_name text not null,
  subject text not null,
  original_slot text not null,
  new_slot text,
  notice_type text not null check (notice_type in ('updated', 'moved', 'unresolvable')),
  message_text text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_notifications_class on public.notifications(class_name);

-- 9. chaos_scenarios (reproducible chaos scenario definitions)
create table if not exists public.chaos_scenarios (
  id text primary key,
  name text not null,
  description text not null default '',
  source text not null check (source in ('manual', 'random', 'adversarial', 'ai_nl')),
  seed integer,
  baseline_version integer not null default 1,
  severity integer not null check (severity >= 1),
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 10. scenario_events (individual disruption events inside a chaos scenario)
create table if not exists public.scenario_events (
  id uuid primary key default gen_random_uuid(),
  scenario_id text not null references public.chaos_scenarios(id) on delete cascade,
  event_order integer not null default 0,
  resource_id text not null references public.resources(id),
  resource_name text not null,
  resource_type text not null check (resource_type in ('teacher', 'room')),
  affected_slots jsonb not null,
  category text not null check (category in ('faculty_absence', 'room_unavailability', 'lab_failure')),
  label text not null
);
create index if not exists idx_scenario_events_scenario on public.scenario_events(scenario_id);

-- 11. simulation_runs (persistent background batch / adversarial job tracker)
create table if not exists public.simulation_runs (
  id text primary key,
  name text not null,
  kind text not null check (kind in ('single', 'batch', 'adversarial', 'optimizer')),
  status text not null check (status in ('queued', 'running', 'completed', 'failed', 'cancelled')),
  seed integer,
  baseline_version integer not null default 1,
  strategy text not null default 'balanced',
  total_scenarios integer not null default 0,
  completed_scenarios integer not null default 0,
  config jsonb not null default '{}'::jsonb,
  summary jsonb,
  error_message text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_sim_runs_status on public.simulation_runs(status);

-- 12. simulation_results (per-scenario solver + validator outcome)
create table if not exists public.simulation_results (
  id text primary key,
  run_id text not null references public.simulation_runs(id) on delete cascade,
  scenario_id text not null references public.chaos_scenarios(id) on delete cascade,
  outcome text not null check (outcome in ('full_recovery', 'partial_recovery', 'unrecoverable', 'no_impact')),
  validation_passed boolean not null,
  affected_sessions integer not null default 0,
  recovered_sessions integer not null default 0,
  unresolved_sessions integer not null default 0,
  recovery_cost integer not null default 0,
  timetable_changes integer not null default 0,
  execution_ms real not null default 0,
  strategy text not null default 'balanced',
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_sim_results_run on public.simulation_results(run_id);
create index if not exists idx_sim_results_outcome on public.simulation_results(outcome);

-- 13. recovery_candidates (saved optimizer strategy comparisons & robust candidates)
create table if not exists public.recovery_candidates (
  id text primary key,
  run_id text references public.simulation_runs(id) on delete set null,
  strategy text not null,
  weights jsonb not null default '{}'::jsonb,
  objective_j real not null default 0,
  inconvenience_d real not null default 0,
  expected_recovery_cost real not null default 0,
  worst_case_recovery_cost real not null default 0,
  student_metrics jsonb not null default '{}'::jsonb,
  validation_passed boolean not null default false,
  timetable_snapshot jsonb not null,
  explanation text not null default '',
  created_at timestamptz not null default now()
);

-- ==========================================================
-- Optimistic Concurrency Metadata Table
-- ==========================================================
create table if not exists public.system_meta (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- ==========================================================
-- Atomic Commit RPC (Prevents Race Conditions)
-- ==========================================================
create or replace function public.commit_timetable_version(
  p_expected_version integer,
  p_new_version integer,
  p_snapshot jsonb,
  p_summary text,
  p_created_by text default 'coordinator'
)
returns jsonb
language plpgsql
security definer
as $$
declare
  v_current integer;
begin
  select coalesce(max(version), 0) into v_current from public.timetable_versions;
  if v_current <> p_expected_version then
    raise exception 'VERSION_CONFLICT: expected %, found %', p_expected_version, v_current
      using errcode = '40001';
  end if;

  insert into public.timetable_versions(version, snapshot, summary, created_by)
  values (p_new_version, p_snapshot, p_summary, p_created_by);

  insert into public.system_meta(key, value, updated_at)
  values ('current_version', to_jsonb(p_new_version), now())
  on conflict (key) do update set value = to_jsonb(p_new_version), updated_at = now();

  return jsonb_build_object('committed_version', p_new_version);
end;
$$;

-- ==========================================================
-- Row Level Security (RLS)
-- Server uses service_role key (never exposed to browser).
-- Anon/authenticated direct table writes are denied by default.
-- ==========================================================
alter table public.resources enable row level security;
alter table public.subjects enable row level security;
alter table public.availability enable row level security;
alter table public.timetable_versions enable row level security;
alter table public.timetable_entries enable row level security;
alter table public.disruptions enable row level security;
alter table public.change_logs enable row level security;
alter table public.notifications enable row level security;
alter table public.chaos_scenarios enable row level security;
alter table public.scenario_events enable row level security;
alter table public.simulation_runs enable row level security;
alter table public.simulation_results enable row level security;
alter table public.recovery_candidates enable row level security;
alter table public.system_meta enable row level security;

-- Read-only policies for authenticated coordinators (public anon remains blocked)
drop policy if exists "authenticated_read_resources" on public.resources;
create policy "authenticated_read_resources" on public.resources for select to authenticated using (true);

drop policy if exists "authenticated_read_timetable" on public.timetable_entries;
create policy "authenticated_read_timetable" on public.timetable_entries for select to authenticated using (true);

drop policy if exists "authenticated_read_availability" on public.availability;
create policy "authenticated_read_availability" on public.availability for select to authenticated using (true);

drop policy if exists "authenticated_read_notifications" on public.notifications;
create policy "authenticated_read_notifications" on public.notifications for select to authenticated using (true);
