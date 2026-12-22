# BHED Frontend

## Local development

```powershell
cd frontend
npm install
Copy-Item .env.example .env
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). By default the frontend
uses the typed mock API and JSON fixtures in `fixtures/`. Set
`NEXT_PUBLIC_USE_MOCK=false` and configure `NEXT_PUBLIC_API_URL` to connect to
the FastAPI backend.

## Checks

```bash
npm run typecheck
npm run lint
npm run format:check
npm run build
```

The Run Lab home page is also the API smoke-test page: model loading exercises
`listModels`, and **Start stress test** exercises `createRun` and the simulated
`getRun` progress polling.
