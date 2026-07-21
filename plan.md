# Shell Fleet Driver Assist — Card Actions Plan

> **A driver-facing self-service web app: when your Shell fuel card is lost or stolen at the pump, you freeze it yourself in seconds — and reverse it just as fast if it turns up again — instead of calling support.**
>
> A **driver** opens the app already linked to their one fuel card (no lookup, no admin, no card list — just their card). From there they can temporarily block it or unblock it. Each action calls Shell's B2B Mobility Card Management API and reflects the real result back in the UI.
>
> **Stack:** TypeScript · Node + Express (backend) · React (frontend) · in-memory session store (no database) · Shell Mobility Card Management API (sandbox)
>

---

## 1. Overview

### 1.1 What this is

A small, focused driver utility, not a fleet-management portal. It exists because today a driver has no self-service option for the most common in-the-moment problem with their fuel card — losing track of it — they have to call support and wait. This app turns that into a 10-second self-serve action.

### 1.2 The one actor

- **Driver** — the only user of this app. No login/signup flow: the driver's single fuel card is already linked to their session (seeded for the demo). No search, no card list, no fleet-admin view — deliberately out of scope (see §8).

### 1.3 The core loop (every use case follows this shape)

```
React form (driver)
      │  POST /api/<action>
      ▼
Express route + validation
      │
      ▼
sessionStore  ← the driver's linked card, last known status, session-local log
      │
      ▼
shellService.<capability>()  ← OAuth2-authenticated call to Shell's Card Management API
      │
      ├─ success ──▶ update session state, return confirmation to React
      └─ failure ──▶ return the provider's error, session state unchanged
```

---

## 2. Use Cases

One use case, mapped to one React form, one Express route, and one `shellService` capability.

---

### UC1 — Card Temporary Block / Unblock

A driver whose card is lost or stolen freezes it instantly using a **reversible** temporary block; if it turns up again, they unblock it — no call required.

**Actor:** Driver.
**Frontend fields:** action (block/unblock), a reason (lost, stolen, found), a confirm step.
**Flow:**
1. Driver taps "Block my card" (or "Unblock").
2. Backend resolves the driver's linked card from the session.
3. Calls the capability to change that card's status.
4. On success: session's cached status updates; UI shows a confirmation with the new status and timestamp.
5. On failure: UI shows the provider's error; card status is left unchanged.

**Capability required:** put a specific card into a **reversible/temporary** blocked state, and reverse that same state back to active — not a permanent block tied to card cancellation/reissue. If the provider's API distinguishes between a one-way permanent block and a reversible temporary block (as Shell's does), this use case must use only the reversible one; the permanent/cancel-and-reissue action is explicitly out of scope (see §7). Read back the confirmed resulting status after each action.

---

## 3. Architecture

### 3.1 Repository structure

```
shell-driver-assist/
├── README.md
├── package.json                 # npm workspaces: server + web
├── tsconfig.json
├── .env.example
│
├── server/
│   ├── src/
│   │   ├── index.ts             # bootstrap, route mounting, static SPA
│   │   ├── config.ts            # typed env loader
│   │   ├── stores/
│   │   │   └── sessionStore.ts  # Map<sessionId, { linkedCard, status }>, TTL sweep
│   │   ├── shellClient.ts       # OAuth2 client-credentials token handling + HTTP client
│   │   ├── routes/
│   │   │   └── cardStatus.ts    # UC1
│   │   ├── services/
│   │   │   └── shellService.ts  # one fn per UC; no Express imports; wraps shellClient
│   │   └── schemas/             # request validation per route
│   └── tests/
│       ├── unit/                 # services, stores, schemas (Shell API mocked)
│       └── integration/          # route -> service wiring
│
└── web/
    └── src/
        ├── main.tsx
        ├── App.tsx
        ├── api.ts                # typed fetch wrappers
        └── components/
            └── CardStatusPanel.tsx    # UC1
```

### 3.2 State & memory model

- **In-memory only** — a single `sessionStore` `Map`, no database. Holds the driver's linked card reference and last known card status.
- **TTL sweep** clears idle sessions so memory doesn't grow unbounded.
- **Seeded identity:** the demo links a session to one pre-known test card/account from env at session start — this replaces any card lookup/search UI (deliberately out of scope, see §8).

### 3.3 Shell API integration

- **Auth:** OAuth2 client-credentials grant against Shell's sandbox, using `SHELL_CLIENT_ID` / `SHELL_CLIENT_SECRET` from env. `shellClient` owns token fetch, caching, and refresh; nothing else talks to Shell directly.
- **Card identity model:** whatever field(s) Shell actually uses to identify a card/account (e.g. a card id, PAN, account number — the agent confirms which) is captured once as the seeded demo identity and reused for the block/unblock action; the app never asks the driver to type it in.

---

## 4. Environment variables

```env
SHELL_CLIENT_ID=            # see local .env (not committed)
SHELL_CLIENT_SECRET=        # see local .env (not committed)
SHELL_API_ENV=sandbox
SHELL_DEMO_CARD_REF=            # the seeded card/account identity used for this demo session

PORT=4000
SESSION_TTL_MINUTES=30
```

---

## 5. Implementation plan (phased)

### Phase 0 — Scaffold
- npm workspaces (`server/`, `web/`); lint/format; `.env.example`; `GET /api/health` green.

### Phase 1 — `shellClient` + auth
- OAuth2 client-credentials token fetch/cache/refresh against the sandbox. Verify: a manual authenticated call succeeds and returns a real response for at least one capability.

### Phase 2 — UC1: Card Temporary Block/Unblock
- Backend capability + route, then UI panel, wired against the confirmed real contract. Confirm the provider's temporary-block and unblock target statuses specifically (not the permanent/one-way block) before wiring the UI.

### Phase 3 — Polish + tests + docs
- Failure states in the panel; unit + integration tests (Shell API mocked); a short README covering setup and a manual test walkthrough for the use case.

---

## 6. Testing strategy

- **Unit** — `shellService` functions with the Shell API mocked (happy + error path each); `sessionStore` TTL and state transitions.
- **Integration** — each route through to its service, Shell API mocked, asserting validation → service call → session update ordering and failure isolation.
- **Manual/live smoke** — one real call per use case against the actual Shell sandbox with the provided credentials, to confirm the real contract matches what was built.

### Acceptance criteria

| ID | Criterion | UC |
| --- | --- | --- |
| AC-01 | Blocking the linked card uses the reversible temporary-block action (not the permanent/one-way block) and updates its status; the UI reflects it | UC1 |
| AC-02 | Unblocking a temporarily-blocked card restores active status | UC1 |
| AC-03 | A failed status change leaves the session's cached status unchanged and surfaces the provider's error | UC1 |
| AC-04 | Every route validates input before any Shell API call | all |
| AC-05 | Session state (linked card, status) survives across actions within the TTL window | all |

---

## 7. Out of scope (mention, don't build)

- **Card search/lookup or multi-card management** — this is a single-card, driver-facing app, not a fleet-admin tool.
- **Real driver authentication/login** — the linked card is seeded per demo session.
- **A persistent database** — in-memory only; a swap-in-later interface is enough, no ORM/schema work now.
- **Permanent block / cancel-and-reissue** — the provider's one-way block action tied to card replacement is explicitly not used or exposed; UC1 only uses the reversible temporary block.
- **PIN assistance and odometer logging** — dropped from this phase's scope.
- **Any fleet-admin use case** (card limits, bulk card management, invoicing, reporting) — explicitly excluded from this phase.

---
