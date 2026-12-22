# ClassRescue — AI Timetable Disruption Engine

Built for **AIgnite 2026** (ACES, Department of Computer Engineering, JSPM's RSCOE, Pune).

ClassRescue accepts everyday-language disruption messages (e.g. `"Patil sir is on leave after 11"`, `"Lab 2 PCs are down today"`), identifies affected classes, finds the minimum-disruption clash-free fix using a deterministic constraint solver, verifies every hard rule independently, updates the live timetable, and generates copy-ready student group notices.

## Features

- **Natural-language disruption parser**: Supports optional free-tier **Gemini** (`GEMINI_API_KEY`) or **Groq** (`GROQ_API_KEY`) extraction with a built-in deterministic parser fallback. Asks for clarification instead of guessing when details are missing or ambiguous.
- **Deterministic constraint solver**:
  - Zero teacher clashes, zero class clashes, zero room clashes.
  - Lab sessions strictly require a Lab room (never an ordinary classroom).
  - Resources are treated as free **only** during periods explicitly listed in the availability table (PDF rule).
  - Supports both same-slot swaps and cross-slot rescheduling (e.g. moving `SY-A DBMS Lab` from `11–12` in `Lab 2` to `12–1` in `Lab 1`).
  - Uses a **Minimum Disruption Score** to pick the least disruptive valid fix.
- **Independent deterministic validator**: Re-checks every hard constraint before showing a preview and again before committing on the server.
- **Cascading disruptions**: Persists all active disruptions. If a new disruption breaks an earlier fix, ClassRescue explicitly reports it and repairs it without reusing unavailable resources.
- **Honest "No Solution" handling**: Never invents a teacher or room; names the exact unresolvable class(es) and slot(s) and offers recovery alternatives.
- **Student notices**: Short, WhatsApp/class-group-ready messages with one-click copy.
- **Audit trail & reset**: Versioned change log and one-click Reset to Sample Timetable button.
- **Supabase-ready storage boundary**: Currently persists to `data/state.json` via `server/storage.ts` (`StateRepository` interface) so Supabase can be swapped in later without touching engine or UI code.

## Getting Started

```bash
npm install
npm run dev
```

- Frontend: http://localhost:5174
- Backend API: http://localhost:3001

Optional environment variables (copy `.env.example` to `.env`):
- `GEMINI_API_KEY` — optional Gemini 2.0 Flash parser
- `GROQ_API_KEY` — optional Groq Llama 3.1 parser

## Tests & Build

```bash
npm test      # Runs automated engine tests covering all PDF scenarios
npm run build # Builds React frontend (dist/) and TypeScript server (dist-server/)
```

## API Endpoints

- `GET /api/health` — server health and active parser providers
- `GET /api/state` — current timetable, resources, availability, active disruptions, and validation
- `POST /api/disrupt` — parse and analyze a natural-language disruption (preview)
- `POST /api/apply` — re-validate and commit a disruption update (with version conflict check)
- `POST /api/reset` — reset to the original AIgnite 2026 sample timetable
