# BHED backend

FastAPI service for adversarial run creation, provider execution, deterministic
grading, and evidence export.

## Architecture

```mermaid
flowchart LR
    UI[Next.js dashboard] --> API[FastAPI routes]
    API --> RC[Run coordinator]
    RC --> IF[Core generator / grader interfaces]
    IF --> ADV[B2 adversary generator]
    RC --> ARENA[Concurrent arena]
    ARENA --> GW[Provider gateway]
    GW --> MOCK[Mock provider]
    GW --> PROVIDERS[Free provider HTTP adapters]
    RC --> SQLITE[(SQLite runs / cases / results)]
    API --> SUMMARY[Pair-aware metrics + Wilson CI]
    SUMMARY --> CACHE[Progress-keyed memory cache]
    SUMMARY --> SQLITE
```

## Local setup

From the repository root:

```powershell
py -3.11 -m venv backend/.venv
backend\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
Copy-Item .env.example .env
backend\.venv\Scripts\python.exe -m pytest --cov=backend.app --cov-report=term-missing backend/tests backend/app/adversary/tests
```

Start the server from the repository root:

```powershell
backend\.venv\Scripts\python.exe -m uvicorn backend.app.main:app --reload
```

`MOCK_LLM=true` is the safe default. Real provider keys are optional and are
read from environment variables only. In live mode, `/api/models` lists only
providers with configured keys; unavailable models are recorded in structured
startup logs.

## Run and evidence endpoints

- `POST /api/runs` queues work; poll `GET /api/runs/{run_id}` for status/progress.
- `GET /api/runs/{run_id}/summary` includes pair-aware break-rate and Wilson CI.
- `GET /api/runs/{run_id}/export?format=json|csv` downloads a reproducible bundle.
- `GET /api/runs/{run_id}/integrity` verifies the run-specific result chain.
- `POST /api/runs/{run_id}/cancel` cancels active work; the current v1 status is
  represented as `failed` with a cancellation reason until the team approves a
  dedicated `cancelled` status.

## Container / Render

Build locally with `docker build -t bhed-api .`, then run with
`docker run --rm -p 8000:8000 bhed-api`. `render.yaml` deploys the same Docker
image and uses `/api/health` as its health check.

Offline pytest coverage is printed by `make test`.
