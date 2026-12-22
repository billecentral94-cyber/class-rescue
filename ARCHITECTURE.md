# ClassRescue X — Architecture

## Overview

ClassRescue X extends the existing verified ClassRescue MVP (React 19 + Vite 6 + TypeScript + Express 5) into an **Academic Chaos Simulator & Resilience Intelligence Platform**.

Core invariant: **The AI layer interprets and explains. The deterministic scheduling engine and independent 7-rule validator remain the sole scheduling authority.**

## Layered Architecture

```text
Browser (React 19 + Vite + Tailwind)
  ├── Live Rescue (existing workflow + recovery strategy selector)
  ├── Chaos Simulator (manual multi-disruption, seeded PRNG, NL builder, adversarial)
  ├── Batch & Scenario Comparison (persistent jobs, progress, refresh recovery, cancel)
  ├── Impact Radar (dependency graph, SPOFs, documented vulnerability formula)
  ├── Resilience Dashboard (actual-simulation metrics, breaking-point curve)
  ├── Recovery Optimizer (α/β/γ objective weights, student experience metrics)
  ├── Timetable & History (entries, versions, rollback, audit logs, notices)
  └── System Status (storage, AI providers, security limits, Supabase readiness)
         │
         ▼ REST API (Express 5 + Zod validation + Rate Limiting + Safe Errors)
Server (server/index.ts)
  ├── Repository Boundary (server/storage.ts)
  │     ├── JsonFileRepository (local dev / fallback: data/state.json + data/chaos.json)
  │     └── SupabaseRepository (server/supabaseRepository.ts — 13 PostgreSQL tables + RLS)
  ├── Background Job Runner (server/jobs.ts — persistent queued/running/completed/failed/cancelled)
  └── Deterministic & AI Engines (server/engine/)
        ├── parser.ts     (Gemini → Groq → deterministic fallback; strict ID/slot sanitization)
        ├── ai.ts         (Provider abstraction: NL scenario builder, explanations, reports, notices)
        ├── solver.ts     (Exact backtracking + configurable strategy weights + partial recovery)
        ├── validator.ts  (Independent 7-rule hard-constraint checker)
        ├── notices.ts    (WhatsApp/class-group notice generator)
        ├── chaos.ts      (Seeded Mulberry32 PRNG, multi-disruption runner, adversarial search)
        ├── analytics.ts  (Real-record resilience metrics & breaking-point detection)
        ├── radar.ts      (Dependency graph, SPOF detection, traceable risk score)
        └── optimizer.ts  (Student Experience Intelligence + J(T) robust objective evaluator)
```

## Key Formulas

### 1. Recovery Objective (per strategy)
For each valid candidate assignment `(slot, teacher, room)` of an affected entry:
- `minimum_changes`: Teacher swap `+10`, Room swap `+10`, Time shift `+50`, Subject affinity `-3`
- `student_first`: Teacher swap `+12`, Room swap `+18`, Time shift `+80`, Same-class disruption penalty `+10`
- `faculty_first`: Teacher swap `+35`, Room swap `+6`, Time shift `+40`, Load balance `+4 × activeLoad`
- `balanced` (default — preserves verified MVP behavior): Teacher swap `+10`, Room swap `+10`, Time shift `+50`, Subject affinity `-3`, Load balance `+1 × activeLoad`

Hard constraints (teacher/class/room clashes, lab-in-lab, strict free-availability table, active disruptions) are **never** violated regardless of weights.

### 2. Robust Timetable Evaluation
$$J(T) = \alpha \cdot D(T) + \beta \cdot \text{ExpectedRecoveryCost}(T) + \gamma \cdot \text{WorstCaseRecoveryCost}(T)$$

- `D(T)`: Student/timetable inconvenience score (unexpected free gaps, room changes, consecutive lecture burden, edge slots, changes from baseline).
- `ExpectedRecoveryCost(T)`: Mean solver recovery cost across tested disruption scenarios (unrecoverable sessions carry a documented high penalty `200`).
- `WorstCaseRecoveryCost(T)`: Maximum observed recovery cost across tested scenarios.

### 3. Impact Radar Vulnerability Score (0–100)
Traceable per-resource score combining real structural dependencies and real simulation failures:
$$\text{Risk}(r) = \text{round}\big(0.45 \cdot \text{StructuralScore}(r) + 0.55 \cdot \text{SimulationScore}(r)\big)$$
When no simulations have run yet, `Risk(r)` transparently reports `StructuralScore(r)` only with `simulationSamples = 0`.
- `StructuralScore(r)`: Weighted combination of active scheduled sessions (`×25`), lab criticality (`+20` if a lab serves a lab session), single-point-of-failure penalty (`+25` when zero spare alternatives exist in that slot), and inverse spare-slot ratio.
- `SimulationScore(r)`: Observed percentage of scenarios involving resource `r` that resulted in `partial_recovery` or `unrecoverable` (weighted `×1.0`) plus normalized recovery cost contribution.

## Security Model
- Strict Zod request validation on every mutating endpoint.
- Optional bearer coordinator token (`ADMIN_API_TOKEN`) protecting mutating routes when set in production.
- In-memory sliding-window rate limiting + hard caps on batch sizes and adversarial depth.
- Server-side `SUPABASE_SERVICE_ROLE_KEY` only — never imported or bundled into `src/`.
- RLS enabled on all 14 Supabase tables; anon writes blocked by default.
- Safe error responses (no stack traces leaked).
