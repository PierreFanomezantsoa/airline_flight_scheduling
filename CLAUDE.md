# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Airline flight scheduling system (M2 internship project, ISALOSYS). Three independent services in one repo, no root-level package manager — run commands from each service's directory. Code comments, docs, commit messages and UI text are in French.

| Directory | Stack | Dev port |
|---|---|---|
| `airline-scheduling-back/back-airline-scheduling/` | NestJS 11 + TypeORM + PostgreSQL, Socket.IO, nodemailer | 3001 |
| `airline-ia/` | Python 3.10: Flask app (`app.py`) + separate FastAPI XGBoost engine (`main.py`) | 5000 (Flask), 8000 (FastAPI) |
| `airline-scheduling-front/` | React 19 + Vite 8 + TypeScript + Tailwind 4, recharts/d3/frappe-gantt | 5173 |

`Mémoire/` is the thesis write-up, not code.

## Commands

**Backend (NestJS)** — in `airline-scheduling-back/back-airline-scheduling/`:
```bash
npm run start:dev          # watch mode
npm run build
npm run lint               # eslint --fix
npm run test:unit          # test/unit
npm run test:integration   # test/integration
npm run test:business      # test/business (OCC business rules)
npm run test:e2e           # test/jest-e2e.json
npm run test:cov
npx jest --config ./jest.config.js test/unit/scheduling.service.spec.ts   # single file
npx jest --config ./jest.config.js -t "name of test"                     # single test
```
Tests live in `test/`, not `src/` (the `jest` block in package.json is ignored — `jest.config.js` is what's used). `jest.config.js` only matches unit/integration/business; e2e uses its own config.

Migrations: TypeORM CLI datasource is `src/config/typeorm.datasource.ts` (reads `.env` via dotenv). At runtime, when `DB_SYNCHRONIZE=true`, pending migrations run **before** synchronize (`migrationsRun: synchronize`) so column renames preserve data — keep that ordering in mind when changing entities; renames need a migration, not just an entity edit.

**AI service (Python)** — in `airline-ia/`:
```bash
pip install -r requirements.txt
python app.py                       # Flask API on 127.0.0.1:5000 (FLASK_HOST/FLASK_PORT/FLASK_DEBUG)
python main.py                      # FastAPI XGBoost engine on :8000
python -m unittest discover tests   # all tests (unittest, not pytest)
python -m unittest tests.test_weather_reliability   # single module
python weather_ml/train_weather_model.py ...        # offline model training, see weather_ml/README.md
```

**Frontend** — in `airline-scheduling-front/`:
```bash
npm run dev
npm run build     # tsc -b && vite build — this is the CI check
npm run lint
```
No frontend tests exist.

## Architecture

### Auth shared across services
NestJS issues a custom HMAC-SHA256 session token (`base64url(payload).signature`, 8h expiry) in `src/auth/auth.service.ts` — not JWT. Flask re-validates the same token in `airline-ia/common/authorization.py` via a global `before_request` hook, so **`AUTH_SECRET` must be identical in both services**. In dev, if `airline-ia/.env` lacks `AUTH_SECRET`, `app.py` falls back to loading the Nest `.env`. Flask also requires `DATABASE_URL` (same PostgreSQL DB as Nest) and refuses to start without it.

Nest roles/guards: `src/auth/guards/session-auth.guard.ts`, `roles.guard.ts`, decorators in `src/auth/decorators/`. Users go through an approval workflow (`src/USER_APPROVAL_WORKFLOW.md`).

### Frontend → services
The frontend talks to **both** Nest and Flask directly. Base URLs come from `VITE_API_BASE_URL` / `VITE_PYTHON_BASE_URL`, defaulting to `http://localhost:3001` / `http://localhost:5000` in dev and `/api` / `/python` in prod (reverse-proxied on the EC2 host). Central client: `src/features/Api/apiService.ts`; some feature components define their own base URLs. There is no router library — navigation is `activeScreen` state in `src/App.tsx`. Features are grouped under `src/features/<domain>/`.

### Backend scheduling core
`FlightsModule` depends on `SchedulingModule`, whose services hold the business rules: `schedule-conflict.service.ts` (aircraft overlap, turnaround, positioning, aircraft status, maintenance limits/slots, crew overlap and rest), `aircraft-availability.service.ts`, `schedule-optimization.service.ts`. Shared policy constants are in `src/common/constants/scheduling-policy.ts`; enums in `src/common/enums/airline.enums.ts`. Crew module adds real-time notifications (Socket.IO gateway) and email reminders.

Note: `IaModule` and `AnalyticsModule` exist in `src/` but are **not imported** in `app.module.ts`, so their routes are not active.

Global `ValidationPipe` uses `whitelist` + `forbidNonWhitelisted` — any DTO field not declared is rejected with 400. CORS allowlist is hardcoded in `src/main.ts` plus `FRONTEND_URL`.

### AI service layout
See `airline-ia/ARCHITECTURE.md`. Layering: `routes/` (Flask Blueprints, HTTP only, registered in `routes/__init__.py`) → `services/` (Flask-independent) → `common/`, `models.py` (SQLAlchemy). `optimization_routes.py` is intentionally not registered because it would clash with `ml_conflicts_bp` on `POST /flights/optimize`.

Weather resilience chain (`services/weather/resilient_service.py`): external API → local ML model (`models/*.joblib`, trained via `weather_ml/`) → stale cache → explicit degraded mode. `trustedForAutomaticStatus` prevents ML-only estimates from triggering automatic critical status changes.

Gotcha: the root file `services.py` (legacy weather API) is shadowed by the `services/` package. `services/weather/api_provider.py` loads it lazily under a different name, or uses `WEATHER_API_CALLABLE=module:function` if set. Don't `from services import ...` expecting the root file.

## CI/CD
- `.github/workflows/ci.yml`: front `npm run build`; back unit → integration → business → e2e → cov → build; IA `python -m compileall`.
- `.github/workflows/deploy.yml`: on push to `master`/`main`, verifies all three, then deploys to EC2 over SSH (prod domain `airline-flight.duckdns.org`). Pushing to master deploys to production.
- `.gitlab-ci.yml` mirrors the verify/build stages for GitLab.
