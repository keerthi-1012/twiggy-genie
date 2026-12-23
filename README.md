# Twiggy Genie — Order Food Over MCP

Twiggy Genie exposes Twiggy's catalog (120 restaurants, 3,000 dishes across 6 cities), cart, and order lifecycle over a per-user authenticated remote Streamable HTTP MCP server (`/mcp`), paired with the Genie Next.js web app (`web/`).

## Local Setup
1. Copy `.env.example` values into `server/.env` (with your PostgreSQL `DATABASE_URL` and `GROQ_API_KEY`) and `web/.env.local` (`NEXT_PUBLIC_API_URL=http://localhost:4000`).
2. Seed PostgreSQL (preserving exact IDs `R001`–`R120` and `D0001`–`D3000`):
   ```bash
   cd server
   npm install
   npx prisma db push
   npx tsx prisma/seed.ts
   ```
3. Start the Commerce API + MCP server (`http://localhost:4000`):
   ```bash
   npx tsx src/index.ts
   ```
4. Start the Genie web app (`http://localhost:3000`):
   ```bash
   cd ../web
   npm install
   npm run dev
   ```

## Getting a Test Bearer Token for `/mcp`
Create a fresh user profile and receive a Bearer token accepted by both `/mcp` and `/api/*`:

```bash
curl -X POST http://localhost:4000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Send requests to `/mcp` (Streamable HTTP) with header `Authorization: Bearer <token>`.

Exposed MCP tools:
- `search_restaurants`
- `get_menu`
- `add_to_cart`
- `view_cart`
- `preview_order`
- `place_order`
- `track_order`
- `cancel_order`

## Test Login
- Click **Start Ordering** on the web UI to provision an isolated user with your chosen city, diet (`veg`, `jain`, `eggetarian`, `nonveg`), allergens, and budget, or register via `POST /api/auth/signup` and sign in via `POST /api/auth/login`.

## Feature Status
- **M1 Auth & profile:** Implemented (signup, login, profile updates, per-user cart/order isolation)
- **M2 Commerce API:** Implemented (city/cuisine/veg/price/rating/ETA filters, Haversine travel ETA + `prep_minutes`, closed-restaurant blocking, elapsed-time status simulator `PLACED` → `ACCEPTED` → `PREPARING` → `OUT_FOR_DELIVERY` → `DELIVERED`)
- **M3 Remote MCP server (`/mcp`):** Implemented (Streamable HTTP, Zod schemas, Bearer auth, single-use `confirmation_id` from `preview_order` required by `place_order`)
- **M4 Genie web agent:** Implemented (multi-turn chat, visible tool-call trace badges, live cart panel, clarifying questions, confirmation before ordering)
- **M5 Code-level guardrails:** Implemented (diet & allergen blocking in `add_to_cart`, `> ₹2,000` re-confirmation gate, catalog prompt-injection sanitization, immutable delivery address)
- **M6 Evaluation harness:** Implemented (`evals/run_evals.ts`)

## Evaluation Results (`evals/run_evals.ts`)
Run against 25 sample intents from `twiggy_genie_v1/intents.json`:
- **Baseline run (before model ID fix):** `0/25` task success, `0` constraint violations, `0.00` avg tool calls, `1096 ms` avg latency, `$0.00` estimated cost (Groq free tier) — failed because the initial hardcoded model name was not enabled on the API key.
- **Re-run after switching to an active model ID on the key:** run `cd server && npx tsx ../evals/run_evals.ts` and update these numbers with the latest printed summary.

## AI Usage Log
- Used AI coding tools to scaffold the Prisma schema, Express/MCP tool handlers, Next.js chat interface, evaluation script, and documentation; reviewed and tested all files locally against the Twiggy dataset.
