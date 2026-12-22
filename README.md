# BHED

## Frontend

The Next.js frontend lives in [`frontend/`](frontend/README.md). To start the
mock-backed Run Lab:

```powershell
cd frontend
npm install
Copy-Item .env.example .env
npm run dev
```

The frontend defaults to local deterministic fixtures; API integration is
configured with `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_USE_MOCK`.
BHED (Behavioral & Hallucination Evaluation Diagnostics) is a diagnostic lab
for stress-testing generative AI systems against adversarial prompts grounded
in Indian contexts. It is not a chatbot.

## Repository layout

- `backend/` — FastAPI API, typed contract schemas, and tests.
- `frontend/` — Next.js application workspace.
- `fixtures/` — deterministic demo data for frontend integration.
- `docs/API_CONTRACT.md` — shared API contract v1.

## Backend setup

Python 3.11 is recommended.

```bash
python -m venv .venv
# Windows PowerShell:
.venv\Scripts\Activate.ps1
# macOS/Linux:
# source .venv/bin/activate
python -m pip install -r backend/requirements.txt
```

Copy `.env.example` to `.env`. The safe default is `MOCK_LLM=true`; do not add
real provider keys until final integration. `NEXT_PUBLIC_USE_MOCK=true` selects
the checked-in frontend fixtures during frontend development.

```bash
python -m uvicorn backend.app.main:app --reload
```

The service listens on `http://127.0.0.1:8000`. Swagger UI is at `/docs`,
health at `/api/health`, and the selectable model list at `/api/models`.
The API allows the local frontend origin `http://localhost:3000`.

## Tests

```bash
python -m pytest backend/tests
```

The fixture validation test checks every checked-in sample payload against the
Pydantic v2 contract models.
