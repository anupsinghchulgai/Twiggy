# Twiggy — System Architecture

Twiggy is a production-structured, AI-powered food ordering platform composed of three integrated components sharing a single PostgreSQL database and a single domain/service layer:

1. **Twiggy Commerce API** (Express 5 + TypeScript + Prisma ORM + PostgreSQL)
2. **Twiggy MCP Server** (Official TypeScript MCP SDK, Streamable HTTP at `/mcp`, 8 typed tools)
3. **Genie AI Web Application** (React 19 + Vite + TypeScript + Tailwind CSS + SSE streaming)

---

## 1. High-Level Architecture Diagram

```mermaid
flowchart TB
    subgraph Client["Client Layer"]
        Web["Genie Web App (React + Vite + Tailwind)"]
        Inspector["MCP Inspector / External MCP Client"]
    end

    subgraph Server["Twiggy Node.js / Express Server"]
        AuthMW["JWT Bearer Auth Middleware"]
        REST["Commerce & Auth REST API (/api/*)"]
        ChatSSE["Chat SSE Endpoint (/api/chat/stream)"]
        MCP["Streamable HTTP MCP Server (/mcp)"]
        Agent["Genie Agent (Gemini / Deterministic Fallback)"]
        MCPClient["Official MCP Client (StreamableHTTPClientTransport)"]

        subgraph Core["Shared Domain & Business Logic"]
            Services["authService · catalogService · cartService · orderService"]
            Safety["Hard Safety Guardrails (safety.ts)"]
            ETA["Deterministic Haversine ETA (eta.ts)"]
            Norm["Canonical Normalizers (normalize.ts)"]
        end
    end

    DB[("PostgreSQL (Prisma ORM)")]
    LLM["Gemini API (@google/genai)"]

    Web -->|"REST + JWT"| AuthMW --> REST
    Web -->|"SSE Stream + JWT"| AuthMW --> ChatSSE
    ChatSSE --> Agent
    Agent -.->|"Tool-calling (when GEMINI_API_KEY set)"| LLM
    Agent -->|"Bearer JWT per user"| MCPClient
    MCPClient -->|"Streamable HTTP JSON-RPC"| MCP
    Inspector -->|"Bearer JWT per user"| MCP

    REST --> Services
    MCP --> AuthMW --> Services
    Services --> Safety
    Services --> ETA
    Services --> Norm
    Services --> DB
```

---

## 2. Database Schema (PostgreSQL + Prisma)

The schema preserves exact dataset primary keys (`R001`–`R120`, `D0001`–`D3000`) for reproducibility and automated evaluation:

```mermaid
erDiagram
    User ||--o{ CartItem : owns
    User ||--o{ OrderConfirmation : owns
    User ||--o{ Order : places
    User ||--o{ Conversation : starts
    Restaurant ||--o{ Dish : serves
    Restaurant ||--o{ Order : fulfills
    Dish ||--o{ CartItem : referenced_in
    Dish ||--o{ OrderItem : ordered_as
    Order ||--o{ OrderItem : contains
    Order ||--o{ OrderEvent : logs
    Conversation ||--o{ Message : contains
```

### Key Models
- **`User`**: Profile, delivery address, optional GPS coordinates, `diet` (`veg` | `nonveg` | `jain` | `eggetarian`), `allergens[]`, `defaultBudget`, `isEvalUser` flag.
- **`Restaurant`**: Exact ID (`R001`–`R120`), `city`, `cuisine`, `description`, `lat`/`lng`, `rating`, `openHours`, `isOpen`, `priceBand`.
- **`Dish`**: Exact ID (`D0001`–`D3000`), `restaurantId`, `vegType` (`veg` | `egg` | `nonveg`), `jainFriendly`, `spiceLevel` (`0`–`5`), `allergens[]`, `allergensKnown` (defaults conservative when missing), `price`, `prepMinutes`, `rating`, `available`.
- **`OrderConfirmation`**: Stores `tokenHash` (SHA-256 of opaque `cfg_*` confirmation ID), `userId`, `restaurantId`, `cartFingerprint` (SHA-256 of canonical sorted cart), `totalAmount`, `requiresHighValueApproval`, `expiresAt`, `consumedAt`.
- **`Order` / `OrderItem` / `OrderEvent`**: Full order snapshot, immutable `confirmationHash` (`@unique`), state transitions, and timestamped event history.
- **`Conversation` / `Message`**: Multi-turn Genie conversations, `stateJson` (last listed dishes & pending confirmation context), tool-call traces, embedded order previews, and placed orders.

---

## 3. API & MCP Architecture

### Why REST and MCP Share One Service Layer
All validation, safety checks, ETA computation, confirmation lifecycle, and order state transitions live in `server/src/domain/*` and `server/src/services/*`. Neither the frontend nor the MCP handlers duplicate ordering logic.

### REST API Endpoints
- **Auth & Profile**: `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/profile`, `PUT /api/profile`, `POST /api/eval/token`
- **Catalog**: `GET /api/meta`, `GET /api/restaurants`, `GET /api/restaurants/:id`, `GET /api/restaurants/:id/menu`
- **Cart**: `GET /api/cart`, `POST /api/cart/items`, `PATCH /api/cart/items/:dishId`, `DELETE /api/cart/items/:dishId`, `DELETE /api/cart`
- **Orders**: `POST /api/orders/preview`, `POST /api/orders`, `GET /api/orders`, `GET /api/orders/:id`, `POST /api/orders/:id/cancel`, `POST /api/orders/:id/simulate-advance`
- **Genie Chat**: `GET /api/chat/mode`, `GET /api/conversations`, `POST /api/conversations`, `GET /api/conversations/:id`, `DELETE /api/conversations/:id`, `POST /api/chat/stream` (SSE)

### MCP Server (`/mcp`)
Stateless per-request **Streamable HTTP** transport powered by `@modelcontextprotocol/sdk`. Every HTTP request:
1. Extracts and verifies the user's `Authorization: Bearer <JWT>` header (returns JSON-RPC `-32001` / HTTP `401` if invalid).
2. Instantiates a fresh user-scoped `McpServer` bound to that exact `User` record so zero cross-user session leakage is possible.
3. Exposes **exactly eight tools** with Zod input & output schemas:
   1. `search_restaurants`
   2. `get_menu`
   3. `add_to_cart`
   4. `view_cart`
   5. `preview_order`
   6. `place_order`
   7. `track_order`
   8. `cancel_order`

---

## 4. Agent Execution Flow

```mermaid
sequenceDiagram
    participant U as User (Web App)
    participant API as POST /api/chat/stream
    participant G as Genie Agent
    participant MCP as Twiggy MCP (/mcp)
    participant DB as PostgreSQL

    U->>API: Message + JWT
    API->>G: Load conversation & user profile
    G->>MCP: Connect StreamableHTTPClientTransport (Bearer JWT)
    G->>MCP: search_restaurants / get_menu
    MCP->>DB: Query restaurants/dishes + safety filter
    MCP-->>G: Safe, sanitized results
    G-->>API: SSE tool_result + streamed tokens
    U->>API: "Add the second one"
    G->>MCP: add_to_cart + preview_order
    MCP->>DB: Guardrail checks + create OrderConfirmation (SHA-256)
    MCP-->>G: Preview + confirmationId
    G-->>U: SSE cart + preview modal (NO order placed!)
    U->>API: Explicit confirm click / "Yes"
    G->>MCP: place_order(confirmationId)
    MCP->>DB: Atomic verify & consume confirmation -> create Order
    MCP-->>G: Order PLACED
    G-->>U: SSE order + tracking link
```

---

## 5. Security Decisions

### Confirmation Lifecycle
```mermaid
stateDiagram-v2
    [*] --> ISSUED: preview_order() creates SHA-256 tokenHash + cartFingerprint
    ISSUED --> EXPIRED: now > expiresAt (TTL 300s)
    ISSUED --> INVALIDATED: cart modified (fingerprint mismatch)
    ISSUED --> BLOCKED_BUDGET: total > defaultBudget without approval
    ISSUED --> BLOCKED_HIGH_VALUE: total > ₹2,000 without highValueApproved
    ISSUED --> CONSUMED: atomic UPDATE WHERE consumedAt IS NULL
    CONSUMED --> [*]: Order created & cart cleared
    CONSUMED --> REJECTED_REPLAY: second call returns CONFIRMATION_ALREADY_USED
```

1. **Opaque cryptographic token**: Generated with `crypto.randomBytes(24).toString('base64url')` (`cfg_*`).
2. **Hashed at rest**: Only `sha256(confirmationId)` is stored in PostgreSQL (`tokenHash @unique`, copied to `Order.confirmationHash @unique`).
3. **Cart integrity binding**: `cartFingerprint = sha256(canonical({ userId, restaurantId, sortedItems }))`. Any quantity/item/price change invalidates the preview.
4. **Atomic consumption**: `updateMany({ where: { id, userId, consumedAt: null }, data: { consumedAt: now } })` inside `prisma.$transaction` prevents concurrent replay attacks.
5. **User isolation**: Every confirmation, cart item, conversation, and order enforces `userId === authenticatedUser.id`.

### Hard Safety Guardrails (Backend Business Logic)
- **Allergens**: Normalized canonically (`peanuts` → `peanut`, `tree nuts` → `tree_nut`, `prawns` → `shellfish`, etc.). Blocked at `add_to_cart`, re-checked at `preview_order` and `place_order`. If `allergensKnown === false` and user has declared allergens, the dish is blocked conservatively.
- **Diet enforcement**:
  - `veg`: Only `vegType === 'veg'`.
  - `jain`: Only `vegType === 'veg' && jainFriendly === true` (never assumed).
  - `eggetarian`: Only `veg` or `egg`.
  - `nonveg`: All allowed.
- **Budget & high-value threshold**: Warns on cart view, blocks `place_order` above `user.defaultBudget` without explicit approval, and strictly blocks `place_order` above `₹2,000` without `highValueApproved: true`.
- **Prompt injection defense**: Restaurant descriptions are inspected by `sanitizeUntrustedText()` to detect and strip control/override directives (e.g. `R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`). Genie's system prompt explicitly classifies restaurant/menu strings as untrusted inert data, and backend business logic prevents any instruction from altering user addresses, safety checks, or confirmation enforcement.

---

## 6. Deterministic ETA Strategy

Implemented in `server/src/domain/eta.ts`:
- Coordinates: uses restaurant `(lat, lng)` and user `(lat, lng)` (defaulting to deterministic city centroid for the user's city).
- Great-circle distance: Haversine formula (`distanceKm`).
- Road distance estimate: `distanceKm × 1.25`.
- Travel time: `max(4, round((roadKm / 22) * 60) + 2)` minutes (22 km/h urban two-wheeler average + 2 min pickup buffer).
- Total ETA: `prepMinutes + travelMinutes`.
- Delivery fee: `₹20` base up to `3 km`, plus `₹5/km` above `3 km`, capped at `₹60`.

---

## 7. Order State Machine & Simulator

Allowed transitions:
- `PLACED` → `ACCEPTED` | `CANCELLED`
- `ACCEPTED` → `PREPARING` | `CANCELLED`
- `PREPARING` → `OUT_FOR_DELIVERY`
- `OUT_FOR_DELIVERY` → `DELIVERED`
- `DELIVERED` / `CANCELLED` → terminal

Both an automatic background interval simulator (`ORDER_SIMULATOR_INTERVAL_SECONDS`) and a manual `POST /api/orders/:id/simulate-advance` endpoint drive transitions and append audit rows to `OrderEvent`.

---

## 8. Design Trade-offs

- **Stateless per-request MCP server**: Slightly higher per-request object allocation (~1ms) in exchange for zero cross-user memory leakage, effortless horizontal scaling, and strict Bearer authentication on every RPC call.
- **Deterministic fallback planner**: When `GEMINI_API_KEY` is omitted, the platform stays 100% runnable offline/in CI using a transparent rule-based planner that still calls the real `/mcp` server and all 8 tools — clearly labeled as `deterministic-fallback` so it is never misrepresented as an LLM.
- **Embedded PostgreSQL dev helper (`npm run db:local`)**: Lets reviewers run genuine PostgreSQL 17 + Prisma ORM locally with zero Docker or global installation required, while production deployments simply point `DATABASE_URL` at any managed PostgreSQL (Neon, Supabase, Railway, Render, RDS).
