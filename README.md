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
