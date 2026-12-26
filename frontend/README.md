# BHED Frontend

Next.js App Router UI for configuring and observing reproducible model stress
tests. The client defaults to deterministic fixture-backed mock mode.

## Prerequisites

- Node.js 20.9 or newer
- npm

## Local development

PowerShell:

```powershell
cd frontend
npm install
if (!(Test-Path .env.local)) { Copy-Item .env.example .env.local }
npm run dev
```

macOS/Linux:

```bash
cd frontend
npm install
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Keep the terminal running
while testing.

## Mock and backend modes

`.env.example` contains safe, non-secret defaults:

```dotenv
NEXT_PUBLIC_API_URL=http://localhost:8000
NEXT_PUBLIC_USE_MOCK=true
```

- **Mock mode:** `NEXT_PUBLIC_USE_MOCK=true` serves the typed JSON fixtures in
  `fixtures/` with deterministic simulated run progress.
- **Backend mode:** run the FastAPI service, set `NEXT_PUBLIC_API_URL` to its
  public base URL, and set `NEXT_PUBLIC_USE_MOCK=false`.
- Restart the dev server after changing `.env.local`; `NEXT_PUBLIC_*` values
  are bundled by Next.js at startup/build time.
- Never put provider keys in frontend variables. Only the backend should hold
  provider credentials.

Manrope is self-hosted with `next/font` and is available under the SIL Open Font
License 1.1 ([Google Fonts](https://fonts.google.com/specimen/Manrope)).
Devanagari text falls back to Noto Sans Devanagari / Nirmala UI. The current
interface has no raster images; use `next/image` for future image assets.

## Tests and build

```bash
npm test
npx playwright install chromium
npm run test:e2e
npm run typecheck
npm run lint
npm run format:check
npm run build
npm audit
```

`npm run test:e2e` starts the local Next.js dev server if one is not already
running. The Playwright smoke test loads the demo preset, submits a mock run,
and verifies navigation to its live status page.

## Folder map

```text
app/                 App Router pages, route boundaries, global styles
components/about/    Methodology rendering
components/i18n/     English/Hindi language provider
components/layout/   Responsive navigation and shared layout
components/ui/       Shared accessible UI primitives
fixtures/            Deterministic mock API responses
hooks/               Reusable React hooks, including usePolling
lib/                 API client, contract types, settings, i18n and validation
tests/unit/           Vitest and React Testing Library tests
tests/e2e/            Playwright browser smoke tests
```

## Vercel deployment

Set the Vercel project root to `frontend`. Configure these public environment
variables in the Vercel project settings:

- `NEXT_PUBLIC_API_URL=https://<your-backend-host>`
- `NEXT_PUBLIC_USE_MOCK=false`

The backend must allow the deployed frontend origin through CORS. Vercel builds
with `npm run build`; no provider secrets belong in the frontend deployment.

## Screenshot placeholders

| Screen                       | Screenshot                                           |
| ---------------------------- | ---------------------------------------------------- |
| Home and evaluation pipeline | Placeholder — add `screenshots/home.png`             |
| Run Lab configuration        | Placeholder — add `screenshots/run-lab.png`          |
| Live run status              | Placeholder — add `screenshots/live-run.png`         |
| History and settings         | Placeholder — add `screenshots/history-settings.png` |
