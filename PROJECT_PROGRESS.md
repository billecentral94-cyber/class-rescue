# ClassRescue — Project Progress & AI Handoff

> **Repository:** `https://github.com/billecentral94-cyber/class-rescue.git` (`main`)  
> **Local Path:** `C:\Users\bille\OneDrive\Documents\Desktop\class-rescue`  
> **Last Updated:** 2026-12-22  
> **Current Milestone:** Phase 2 Complete (Live Browser QA & Mobile UX Polish Verified & Pushed)

---

## 1. Phase Status Overview

| Phase | Scope | Status |
|---|---|---|
| **Phase 1** | Core MVP (shared types, sample data, parser, solver, validator, notices, Express API, React UI, tests) | **Done & Verified** |
| **Phase 2** | Live Visual QA & UX Polish (desktop `1280×800` + mobile `390×844` real browser audit & fixes) | **Done & Verified** |
| **Phase 3** | AI Parser Activation (`GEMINI_API_KEY` / `GROQ_API_KEY` live free-tier testing) | **Pending** (code wired; no API key configured yet) |
| **Phase 4** | Supabase Persistence (`SupabaseRepository` behind `server/storage.ts`) | **Pending** (currently `data/state.json`) |
| **Phase 5** | Production Deployment (public URL + live E2E verification + 2-min demo) | **Pending** |
| **Optional** | Ripple visualization, what-if compare, version rollback UI, availability heatmap | **Deferred** (post-core) |

---

## 2. AIgnite 2026 PDF Requirements Status

| # | PDF Requirement | Status | Implementation |
|---|---|---|---|
| 1 | Understand natural-language disruption; ask if unclear | **Verified** | `server/engine/parser.ts` (Gemini/Groq optional + deterministic fallback) |
| 2 | Suggest free replacement & explain why; lab needs a lab | **Verified** | `server/engine/solver.ts` (Minimum Disruption Score + explicit reasons) |
| 3 | Zero teacher, class, or room clashes (program-verified) | **Verified** | `server/engine/validator.ts` (7 independent deterministic hard rules) |
| 4 | Handle cascading/second disruption; detect & repair broken prior fixes | **Verified** | `server/engine/solver.ts` persists `activeDisruptions` & flags `brokenPriorFixes` |
| 5 | Write short class-group-ready student notice | **Verified** | `server/engine/notices.ts` + one-click Copy / Copy All in UI |
| 6 | Admit when there is no solution; never invent teacher/room | **Verified** | Exact backtracking + partial solver + recovery alternatives |

---

## 3. Phase 2 — Live Visual QA & UX Polish Results

### Real Browser Audit (`http://localhost:5174`, Desktop `1280×800` & Mobile `390×844`)
- **Initial Load (Desktop):** PASS — All 4 PDF sample timetable rows, Free Periods Table (`Kulkarni`, `Joshi`, `Deshmukh`, `303`, `Lab 1`), header badges, zero console errors, zero failed network requests.
- **Ambiguous Input Check:** PASS — `"Patil sir is busy"` asked *from what time*; `"Sharma sir is on leave today"` listed known faculty/rooms without modifying the timetable.
- **Disruption 1 (`"Patil sir won't be there post 11"`):** PASS — Previewed only `SY-B DSA (11–12)` (`Patil → Deshmukh`), `SY-A DSA (10–11)` untouched, 7/7 deterministic checks `PASSED`, WhatsApp notice generated, `Copy` toggled to `Copied`, approved to `v2` with toast and audit log.
- **Disruption 2 (`"Lab 2 PCs are down today"`):** PASS — Cascading from `v2`, moved `SY-A DBMS Lab` from `11–12` (`Lab 2`) to `12–1` (`Lab 1`, never classroom `303`), kept `Kulkarni`, kept Patil's fix intact, approved to `v3`.
- **Disruption 3 (`"Lab 1 is unavailable today"`):** PASS — Displayed amber **Earlier Fix Invalidated** alert, status `No Valid Solution Found`, named `SY-A DBMS Lab`, invented no fake lab, listed recovery alternatives, committed to `v4` with red `Unresolved` row (`—` for Faculty/Room).
- **Reset Sample:** PASS — Restored `v1`, all 4 rows `Original`, cleared active disruptions, `Zero Clashes Verified`.
- **Edge Cases:** PASS — Empty/whitespace input keeps submit disabled; standalone `Lab 2 PCs are down today` previews cleanly (`Disruption Score: 57`); `Discard Preview` does not mutate state.

### Mobile UX Fixes Applied (`src/App.tsx`) & Re-Verified (`390×844`)
1. Added responsive stacked card layout (`sm:hidden`) for `Today's Timetable` — eliminates horizontal table scroll, hidden `Room`/`Status` columns, and narrow-column wrapping of reason text. Desktop keeps the original table (`hidden sm:block`).
2. Changed `<header>` from `sticky` to `sm:sticky` so mobile header scrolls cleanly instead of consuming ~19% of viewport height.
3. Added `whitespace-nowrap` to `PARSER: ...` badge so it stays on one crisp line.
4. Stacked preview action buttons full-width on mobile (`flex-col-reverse sm:flex-row`, `w-full sm:w-auto`).
5. Repositioned toast (`bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-sm pointer-events-none`) so it never blocks clicking controls underneath.
- **Re-verification:** All 6 mobile follow-up checks **PASS** in live browser; zero duplicate cards in `Free Periods Table`.

---

## 4. Verified Automated Checks (Post-Fix)

- **Regression Tests (`npm test`):** `8/8 PASSED`
- **Type-Check (`npx tsc --noEmit`):** `PASSED`
- **Production Build (`npm run build`):** `PASSED` (`dist/` + `dist-server/`)
- **Console / Network Errors in Browser Audit:** `0` console errors, `0` failed requests

---

## 5. Architecture & Key File Map (Unchanged Core Decisions)

- **Stack:** React 19 + Vite 6 + TypeScript + Tailwind CSS (`src/`) + Express 5 + TypeScript (`server/`)
- **Scheduling Engine:** Exact backtracking search (`server/engine/solver.ts`) preserving globally optimal Minimum Disruption Score
- **Availability Rule:** Resources are free strictly only when keeping their original slot OR explicitly listed in `freeAvailability`
- **Subject Qualifications:** Soft preference (`-3`) since PDF sample data provides no qualifications for `Joshi` or `Deshmukh`
- **Commit Safety:** `POST /api/apply` always reruns solver + independent validator server-side, guarded by commit mutex and `expectedVersion` (`409`)
- **Storage Boundary:** `server/storage.ts` (`StateRepository` interface backed by `data/state.json`, ready for `SupabaseRepository`)

Key files: `shared/types.ts`, `shared/sampleData.ts`, `server/engine/parser.ts`, `server/engine/solver.ts`, `server/engine/validator.ts`, `server/engine/notices.ts`, `server/storage.ts`, `server/index.ts`, `src/api.ts`, `src/App.tsx`, `tests/engine.test.ts`.

---

## 6. Known Limitations / Remaining Work

- **Not yet deployed** to a public URL (Phase 5).
- **Supabase not connected** — local JSON (`data/state.json`) only (Phase 4).
- **No live Gemini/Groq API key configured in `.env`** — deterministic parser fallback is active (Phase 3).
- **Multi-day / custom timetable editing** not implemented.
- **Optional advanced features** (ripple visualization, what-if compare, rollback UI, heatmap) remain unstarted.

---

## 7. Next Phase Instructions

To continue with **Phase 3 (AI Parser Activation)**:
- Provide a free-tier `GEMINI_API_KEY` and/or `GROQ_API_KEY` in `.env` (never commit `.env`), then test paraphrases, slang, typos, and incomplete requests.

To skip straight to **Phase 4 (Supabase Persistence)**:
- Provide your Supabase project URL and keys (service-role kept strictly server-side in `.env`, never in `src/`).

---

## 8. Quick Commands

```bash
cd C:\Users\bille\OneDrive\Documents\Desktop\class-rescue
npm run dev      # Frontend: http://localhost:5174 | API: http://localhost:3001
npm test         # Run 8 automated engine tests
npm run build    # Production build (dist/ and dist-server/)
npm start        # Run compiled API server
```
