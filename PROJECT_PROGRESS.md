# ClassRescue — Project Progress & AI Handoff

> **Repository:** `https://github.com/billecentral94-cyber/class-rescue.git` (`main`)  
> **Local Path:** `C:\Users\bille\OneDrive\Documents\Desktop\class-rescue`  
> **Last Updated:** 2026-12-22  
> **Current Milestone:** Phase 1 Complete (Core MVP Built, Verified & Pushed)

---

## 1. Objective & Problem Statement Alignment

Built **ClassRescue** for **AIgnite 2026** (Solo, 2 hours, build & deploy).  
All 6 PDF solution requirements are implemented and verified locally:

| # | PDF Requirement | Status | Implementation |
|---|---|---|---|
| 1 | Understand natural-language disruption; ask if unclear | Done | `server/engine/parser.ts` (Gemini/Groq optional + deterministic fallback) |
| 2 | Suggest free replacement & explain why; lab needs a lab | Done | `server/engine/solver.ts` (Minimum Disruption Score + explicit reasons) |
| 3 | Zero teacher, class, or room clashes (program-verified) | Done | `server/engine/validator.ts` (7 independent deterministic hard rules) |
| 4 | Handle cascading/second disruption; detect & repair broken prior fixes | Done | `server/engine/solver.ts` persists `activeDisruptions` & flags `brokenPriorFixes` |
| 5 | Write short class-group-ready student notice | Done | `server/engine/notices.ts` + one-click Copy / Copy All in UI |
| 6 | Admit when there is no solution; never invent teacher/room | Done | Exact backtracking + maximum-coverage partial solver + unresolvable recovery suggestions |

---

## 2. Completed Phase: Phase 1 — Core MVP

### Architecture
- **Frontend:** React 19 + Vite 6 + TypeScript + Tailwind CSS (`src/`)
- **Backend:** Express 5 + TypeScript (`server/`)
- **Shared Core Contracts & Sample Data:** `shared/types.ts`, `shared/sampleData.ts`
- **Persistence (Temporary):** Local JSON file (`data/state.json`) behind `StateRepository` interface in `server/storage.ts` — designed to be swapped directly to **Supabase** in a later phase without changing engine or UI logic.

### Key File Map
- `shared/types.ts` — Canonical types (`TimeSlot`, `Resource`, `TimetableEntry`, `Disruption`, `ChangeProposal`, `ValidationResult`, `Notice`, `AnalysisResponse`, `AppState`)
- `shared/sampleData.ts` — Exact AIgnite 2026 PDF Page 3 sample timetable & free-period availability table
- `server/engine/parser.ts` — Optional Gemini (`gemini-2.0-flash`) / Groq (`llama-3.1-8b-instant`) JSON extraction with strict sanitization + deterministic NLP fallback
- `server/engine/solver.ts` — Exact backtracking constraint solver with Minimum Disruption Score:
  - Enforces `"free ONLY in explicitly listed availability periods"` (PDF rule)
  - Supports same-slot teacher/room swaps (`+10` penalty) and cross-slot rescheduling (`+50` penalty)
  - Treats `preferredSubjects` as soft preference (`-3`) so missing PDF qualifications never block valid swaps
  - Gentle load balancing prefers teachers with fewer scheduled classes (`Deshmukh` over `Joshi` at `11–12`)
  - Detects and reports broken prior fixes when a subsequent disruption invalidates them
  - Never invents resources when no valid replacement exists
- `server/engine/validator.ts` — Independent deterministic validator checking 7 hard rules (teacher/class/room clashes, lab-in-lab, availability-table membership, active disruptions respected, valid resource IDs)
- `server/engine/notices.ts` — Short WhatsApp/class-group notice generator (`updated`, `moved`, `unresolvable`)
- `server/storage.ts` — `StateRepository` interface (`load`, `save`, `reset`) using `data/state.json`
- `server/index.ts` — REST API (`GET /api/health`, `GET /api/state`, `POST /api/disrupt`, `POST /api/apply`, `POST /api/reset`) with commit mutex and optimistic `expectedVersion` conflict check (`409`)
- `src/api.ts` — Typed frontend API client
- `src/App.tsx` — Coordinator dashboard (disruption input + quick chips, active disruption badges, clarification prompt, broken-fix banner, preview diff cards, independent validator checklist, copyable notices, highlighted timetable diff table, free-periods matrix, audit history, reset button)
- `tests/engine.test.ts` — Automated test suite covering 8 core & edge-case scenarios
- `README.md` — Run, test, env, and API documentation
- `.env.example` — Env placeholders (`PORT`, `GEMINI_API_KEY`, `GROQ_API_KEY`, future Supabase vars)

---

## 3. Verified Test Results

All checks passed on `2026-12-22` (Commit `2c27269`):

1. **Automated Unit/Engine Tests (`npm test`):** `8/8 PASSED`
   - Equivalent phrasing (`"Patil sir is on leave after 11"` vs `"Patil sir won't be there post 11"`)
   - Clarification prompt when time is missing (`"Patil sir is busy"`)
   - Clarification prompt for unknown resource (`"Sharma sir is on leave today"`)
   - `SY-B DSA (11–12)` fixed without touching `SY-A DSA (10–11)`, zero clashes
   - Cascading `"Lab 2 PCs are down today"` moves `SY-A DBMS Lab` to `12–1` in `Lab 1` (never classroom `303`)
   - 3rd disruption (`"Lab 1 is unavailable today"`) detects broken prior fix and admits no solution without inventing a lab
   - Breaking a teacher fix detects it and repairs using remaining free teacher without reusing `Patil`
   - Independent validator catches teacher clash and lab-in-classroom violations
2. **Type-Check & Build (`npx tsc --noEmit && npm run build`):** `PASSED`
   - Frontend bundle: `dist/` (`vite build` — 3.13s)
   - Server bundle: `dist-server/` (`tsc -p tsconfig.server.json`)
3. **Compiled API Smoke Test (`node dist-server/server/index.js`):** `PASSED`
   - `GET /api/health` → `ok: true`, `storage: "local-json"`, deterministic fallback active
   - `POST /api/disrupt` (`"Patil sir is on leave after 11"`) → `proposed`, `valid: true`, Notice: `Notice (SY-B): DSA (11–12) updated — Teacher: Deshmukh (was Patil).`
   - `POST /api/apply` → committed `version: 2`
   - `POST /api/disrupt` (`"Lab 2 PCs are down today"`) → `proposed`, `valid: true`, Notice: `Notice (SY-A): DBMS Lab moved from 11–12 to 12–1 | Room: Lab 1 (was Lab 2).`
   - `POST /api/disrupt` (`"Patil sir is busy"`) → `needs_clarification`
   - `POST /api/reset` → restored initial sample state

---

## 4. Key Architectural Decisions & Tradeoffs

1. **Stack Choice:** React + Vite + TypeScript + Express (instead of Python FastAPI + OR-Tools) to keep the codebase unified, deploy fast within competition time, and share exact TypeScript types across client/server. For the timetable size, exact backtracking search guarantees globally optimal Minimum Disruption Score instantly.
2. **Availability Rule:** Resources are treated as free **strictly** only if keeping their own original slot OR explicitly listed in `freeAvailability`. This matches the PDF Page 2 rule verbatim.
3. **Subject Qualifications:** Kept as a soft preference (`-3` score) because the PDF sample data does not specify subject qualifications for `Joshi` or `Deshmukh`.
4. **Two-Step Preview → Approve:** Coordinator sees affected classes, before/after diff, reason, validation results, and notice before clicking **Approve & Update Timetable**. Server re-runs solver + validator on commit (`POST /api/apply`).
5. **Local JSON Storage First:** Deferred Supabase integration per user request (`data/state.json` via `StateRepository`).

---

## 5. Known Limitations / Not Done Yet

- **Not yet deployed** to a live public URL (required by PDF: *"Build and deploy"*).
- **Supabase not yet connected** — currently persists locally to `data/state.json` (which is gitignored and ephemeral on serverless hosts).
- **No live LLM key configured in `.env`** — currently uses deterministic NLP parser fallback (`GEMINI_API_KEY` and `GROQ_API_KEY` are supported and ready).
- **No UI browser screenshot audit yet** — functional API and build verified, visual inspection pending.
- **No multi-day/custom timetable editor yet** — scoped strictly to today's PDF sample timetable.
- **Optional advanced features deferred** — ripple visualization, what-if compare mode, version rollback UI, heatmap.

---

## 6. Recommended Next Phases

- **Phase 2 — Live Visual QA & UX Polish:** Start dev server, test full UI flow in browser (desktop & mobile), verify copy buttons, badges, and any edge phrasing.
- **Phase 3 — AI Parser Activation (Optional):** Add free-tier `GEMINI_API_KEY` or `GROQ_API_KEY` in `.env` and test messy/slang disruption messages.
- **Phase 4 — Supabase Persistence:** Create Supabase tables (`resources`, `availability`, `timetable_entries`, `disruptions`, `change_logs`) and implement `SupabaseRepository` behind `server/storage.ts`.
- **Phase 5 — Production Deployment:** Deploy frontend + backend (Render/Railway/Vercel) with env vars, verify live URL end-to-end, and prepare 2-minute demo script.

---

## 7. Quick Commands

```bash
cd C:\Users\bille\OneDrive\Documents\Desktop\class-rescue
npm run dev      # Frontend: http://localhost:5174 | API: http://localhost:3001
npm test         # Run 8 automated engine tests
npm run build    # Production build (dist/ and dist-server/)
npm start        # Run compiled API server
```
