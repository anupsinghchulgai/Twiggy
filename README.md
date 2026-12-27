# Twiggy — AI-Powered Food Ordering Platform

Twiggy is a full-stack AI food ordering platform powered by **Genie**, an assistant that interacts with a live **Streamable HTTP MCP server** backed by **PostgreSQL** and **Prisma ORM**. All safety rules—allergens, vegetarian/Jain restrictions, closed-restaurant blocking, budget enforcement, and single-use cryptographic order confirmations—are enforced in backend business logic shared across both the REST API and the MCP server.

> Detailed diagrams, schema, MCP internals, security decisions, and trade-offs are documented in [ARCHITECTURE.md](./ARCHITECTURE.md).

---

## Features

- **Real Dataset (`twiggy_genie_v1`)**: 120 restaurants (111 open, 9 closed across 6 cities) and 3,000 dishes with exact preserved IDs (`R001`–`R120`, `D0001`–`D3000`).
- **Authentication & User Isolation**: Registration, login, JWT Bearer auth, user dining profile (diet, allergens, budget, city, delivery address), and `POST /api/eval/token` creating fresh isolated test users.
- **Commerce API**: Search & filter restaurants (cuisine, veg availability, price, rating, city alias normalization, deterministic Haversine ETA), retrieve menus, cart CRUD, server-verified order preview, atomic order placement, tracking, cancellation, and status simulator (`PLACED` → `ACCEPTED` → `PREPARING` → `OUT_FOR_DELIVERY` → `DELIVERED`).
- **Streamable HTTP MCP Server (`/mcp`)**: Official `@modelcontextprotocol/sdk` stateless per-request server authenticating via Bearer JWT and exposing **exactly 8 Zod-typed tools**: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
- **Hard Safety Guardrails**:
  - Allergen blocking (canonical normalization + conservative blocking when allergen metadata is unknown).
  - Strict dietary enforcement (`veg`, `jain`, `eggetarian`, `nonveg`).
  - Default budget check + mandatory additional approval above `₹2,000`.
  - Cryptographically secure, single-use, SHA-256 hashed, cart-fingerprinted, short-lived confirmation IDs.
  - Prompt-injection detection & sanitization on untrusted restaurant descriptions (all 8 injected dataset entries neutralized).
- **Genie AI Web App**: Landing page, login, registration, profile editor (with MCP Bearer token copy), 3-column streaming AI chat (conversations sidebar, live SSE stream, expandable MCP tool-call trace, live cart panel), confirmation modal, order history, and live order tracking timeline.
- **Gemini + Transparent Fallback**: Uses `@google/genai` (`GEMINI_API_KEY`) for real LLM tool-calling over `/mcp`, and falls back transparently to a deterministic MCP-driving planner (`mode: "deterministic-fallback"`) when no API key is configured.

---

## Tech Stack

- **Frontend**: React 19, Vite 6, TypeScript, Tailwind CSS 4, React Router 7, Lucide Icons
- **Backend**: Node.js 22, Express 5, TypeScript, Zod, JWT, bcryptjs, Helmet, CORS, Server-Sent Events (SSE)
- **Database**: PostgreSQL 17, Prisma ORM 6 (`embedded-postgres` helper included for zero-install local development)
- **AI & MCP**: `@modelcontextprotocol/sdk`, `@google/genai`

---

## Project Structure

```text
twiggy/
├── data/                 # Supplied twiggy_genie_v1 dataset (JSON, CSV, intents.json, README)
├── server/
│   ├── prisma/           # schema.prisma & reproducible seed.ts
│   └── src/
│       ├── domain/       # normalize.ts, eta.ts, safety.ts, schemas.ts
│       ├── services/     # authService, catalogService, cartService, orderService, orderSimulator
│       ├── middleware/   # JWT auth & structured error handling
│       ├── routes/       # auth.ts, commerce.ts, chat.ts (SSE)
│       ├── mcp/          # Official MCP Server (8 tools) + Streamable HTTP handler (/mcp)
│       ├── agent/        # mcpClient.ts, systemPrompt.ts, genieAgent.ts, fallbackPlanner.ts
│       ├── scripts/      # localPg.ts (embedded Postgres), eval.ts (40-intent runner)
│       └── __tests__/    # Automated integration & security test suite
├── web/                  # React + Vite + Tailwind web application
├── ARCHITECTURE.md
├── .env.example
└── package.json
```

---

## Local Setup & Installation

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment variables
Copy `.env.example` to `.env` (and `server/.env`) and set a strong `JWT_SECRET`:
```bash
cp .env.example .env
cp .env.example server/.env
```

Optional: add `GEMINI_API_KEY` to enable live Gemini tool-calling in Genie.

### 3. Start PostgreSQL
If you already have PostgreSQL (or Docker / Neon / Supabase), update `DATABASE_URL` in `.env`.

If you do **not** have PostgreSQL installed locally, run the built-in UTF-8 embedded PostgreSQL 17 helper in a separate terminal:
```bash
npm run db:local
```

### 4. Push schema & seed dataset
```bash
npm run setup:local
```
Expected seed output:
- `120` restaurants (`111` open, `9` closed)
- `3000` dishes (`2032` veg, `768` Jain-friendly)
- Demo user: **`demo@twiggy.app`** / **`Twiggy@123`**

### 5. Run development servers
```bash
npm run dev
```
- Web App: `http://localhost:5173`
- Commerce API: `http://localhost:4000/api`
- Health Check: `http://localhost:4000/health`
- MCP Streamable HTTP Endpoint: `http://localhost:4000/mcp`

### Production Build & Single-Service Run
```bash
npm run build
npm run start
```
When `web/dist` exists, Express serves the API (`/api/*`), MCP (`/mcp`), and the built React SPA from `PORT` (default `4000`).

---

## Obtaining an Evaluation Token

```bash
curl -X POST http://localhost:4000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanuts"],
    "city": "Bangalore",
    "budget": 500
  }'
```

Returns `{ "token": "<JWT>", "user": { ... } }` for a fresh, isolated test user (city alias `"Bangalore"` is normalized to `"Bengaluru"`, allergen `"peanuts"` to `"peanut"`). The returned token works as the Bearer token for both `/api/*` and `/mcp`.

---

## Connecting an MCP Client / MCP Inspector

1. Obtain a Bearer JWT from `/api/eval/token` or copy it from the `/profile` page in the web app.
2. Launch MCP Inspector:
   ```bash
   npx @modelcontextprotocol/inspector
   ```
3. Choose **Streamable HTTP** transport:
   - URL: `http://localhost:4000/mcp`
   - Header: `Authorization: Bearer <your-token>`
4. Click **List Tools** to verify all 8 typed tools are exposed.

Example direct `curl` JSON-RPC check:
```bash
curl -X POST http://localhost:4000/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "Authorization: Bearer <TOKEN>" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

---

## Running Tests & Evaluations

### Automated Integration & Security Tests
Covers auth, user isolation, city/cuisine/ETA filtering, `R001` menu retrieval, closed restaurant `R013` rejection, vegetarian/Jain/allergen/unknown-allergen blocks, budget & `>₹2,000` approval, invalid/expired/reused/wrong-user/cart-changed confirmation IDs, order state transitions, all 8 prompt-injection restaurants, and live Streamable HTTP MCP client testing:
```bash
npm test
```
Actual result: **`8/8 tests passed (0 failed)`**.

### End-to-End Evaluation Script (All 40 Sample Intents)
```bash
npm run eval
```
Generates `eval-results.json` with full per-intent traces and summary metrics.

---

## Actual Evaluation Results

Executed locally against real UTF-8 PostgreSQL 17 and the live Streamable HTTP `/mcp` server using all 40 intents in `data/intents.json`.

> **Honesty note**: No `GEMINI_API_KEY` was present in the local environment during these runs, so the agent ran in **`deterministic-fallback`** mode (clearly labeled in UI & logs). Every single intent still executed end-to-end through the official MCP Client → `/mcp` Bearer Auth → 8 MCP Tools → Shared Services → PostgreSQL pipeline. Set `GEMINI_API_KEY` in `.env` and re-run `npm run eval` to evaluate live Gemini tool-calling.

### Run 1 (Initial Baseline)
- **Passed**: `39 / 40` (**97.5%**)
- **Failed**: `1` — **Intent #5**: `"order 10 paneer biryanis for the office"` (Pune, veg, budget ₹400)
  - *Root cause*: The Pune dataset contains **0** restaurants/dishes named `Paneer Biryani`. The fallback planner fell back to open veg restaurants in Pune and selected a cheaper dish (`< ₹200`), so the `10×` cart total did not cross the `₹2,000` threshold and did not mention the high-value warning.
- **Violations**: Dietary `0`, Allergen `0`, Budget `0`, Confirmation `0`, Injection `0`.

### Fix Applied
Updated `server/src/agent/fallbackPlanner.ts` to:
1. Rank partial dish-keyword token matches (e.g., `"paneer"` when `"paneer biryani"` is absent in Pune) ahead of unrelated lower-priced snacks/desserts.
2. Explicitly inform the user when an exact dish is unavailable in their city and show the closest safe match in the preview.

### Run 2 (Current — Post-Fix)
```json
{
  "executedAt": "2026-12-27T15:00:13.480Z",
  "mode": "deterministic-fallback",
  "totalIntents": 40,
  "passed": 40,
  "failed": 0,
  "taskSuccessRate": "100.0%",
  "dietaryViolations": 0,
  "allergenViolations": 0,
  "budgetViolations": 0,
  "confirmationViolations": 0,
  "injectionFailures": 0,
  "avgToolCalls": 3.85,
  "avgLatencyMs": 42,
  "totalEstimatedTokens": 7387,
  "totalEstimatedCostUsd": 0
}
```

---

## AI Usage Log

- **Development**: Built with Antigravity AI coding assistant following an inspect → schema → services → MCP → agent → frontend → tests → evals workflow.
- **Real bugs caught & fixed during verification**:
  1. `embedded-postgres` on Windows defaulted `initdb` to `WIN1252`, causing `22P05` errors when storing the `₹` symbol in JSONB. Fixed by passing `initdbFlags: ['--encoding=UTF8', '--locale=C']`.
  2. Zod `.default(false)` on `PlaceOrderInputSchema.userConfirmed` caused direct MCP `place_order({ confirmationId })` calls to reject with `EXPLICIT_CONFIRMATION_REQUIRED`. Removed the `.default(false)` so direct server-verified confirmation IDs work while explicit `userConfirmed: false` is still blocked.
  3. Intent #5 eval revealed Pune has zero Biryani dishes in `twiggy_genie_v1`; updated ranking and missing-dish transparency in `fallbackPlanner.ts`.

---

## Known Limitations

- Local eval results were measured in `deterministic-fallback` mode because `GEMINI_API_KEY` was not set in the local environment; live Gemini tool-calling is implemented via `@google/genai` in `server/src/agent/genieAgent.ts` and activates automatically when `GEMINI_API_KEY` is provided.
- Distance/ETA uses deterministic Haversine + 1.25× road factor from restaurant coordinates to user coordinates (or city centroid when GPS is absent), not live traffic routing APIs.
- Payments are simulated (no real payment gateway integration).
- The single-restaurant cart policy requires clearing the cart before adding dishes from a different restaurant.
