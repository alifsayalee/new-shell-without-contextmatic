# Shell Driver Assist

A driver-facing self-service web app: when your Shell fuel card is lost or stolen at the pump,
freeze it yourself in seconds — and reverse it just as fast if it turns up again — instead of
calling support.

The app links to one seeded demo card (from `.env`) and lets the driver **temporarily block**
or **unblock** it. Every action is a real call to Shell's B2B Mobility Card Management API
(sandbox).

## Stack

TypeScript · Node + Express (backend) · React + Vite (frontend) · in-memory session store
(no database) · Shell Card Management API (sandbox)

## Setup

```bash
npm install
cp .env.example .env   # fill in your Shell sandbox credentials + demo card ref
```

`.env` fields:

| Variable | Meaning |
| --- | --- |
| `SHELL_CLIENT_ID` / `SHELL_CLIENT_SECRET` | OAuth2 client-credentials for Shell's sandbox |
| `SHELL_API_ENV` | `sandbox` or `production` |
| `SHELL_DEMO_CARD_REF` | The one card linked to this demo session, e.g. `PayerNumber=CZ00000927;ColCoCode=32;CardId=491607;PAN=7077327290223444468`. **Must identify a real card in the sandbox** — this app has no card lookup/search UI by design. |
| `PORT` | Backend port (default `4000`) |
| `SESSION_TTL_MINUTES` | How long an idle driver session is kept in memory |

## Run it

```bash
# two terminals
npm run dev:server   # Express API on :4000
npm run dev:web      # Vite dev server on :5173, proxies /api to :4000
```

Open http://localhost:5173.

For a single-process production-style run:

```bash
npm run build
npm start             # serves the built frontend + API from :4000
```

## Manual test walkthrough (browser)

1. Open http://localhost:5173. The card panel loads and shows the real current status of the
   seeded demo card (e.g. "Active").
2. Click **Block my card** → choose a reason (Lost/Stolen) → **Confirm block**.
3. The status badge immediately shows an in-progress state (e.g. "Active (Block in progress)")
   with a spinner, and both action buttons are disabled while Shell processes the request.
   **In the sandbox this settles after roughly 30–60 seconds** — the panel polls automatically
   and updates itself to "Temporary Block (Customer)" once Shell confirms it, no refresh needed.
4. Click **Unblock my card** → **Confirm unblock**. Same in-progress → settled flow, ending back
   at "Active".
5. The "Recent activity" list on the panel logs every submitted action and its result.

## Manual test walkthrough (curl)

```bash
# Check current status (this call also creates your session cookie)
curl -s -c cookies.txt http://localhost:4000/api/card/status

# Block it (reason: Lost or Stolen)
curl -s -b cookies.txt -c cookies.txt -X POST http://localhost:4000/api/card/block \
  -H "Content-Type: application/json" -d '{"reason":"Lost"}'

# Poll status until it settles (statusId 41 = Temporary Block (Customer))
curl -s -b cookies.txt http://localhost:4000/api/card/status

# Unblock it
curl -s -b cookies.txt -X POST http://localhost:4000/api/card/unblock \
  -H "Content-Type: application/json" -d '{"reason":"Found"}'

# Poll again until it settles back to Active (statusId 1)
curl -s -b cookies.txt http://localhost:4000/api/card/status
```

A failed action (e.g. attempting to block a card that's already blocked) returns a `409` with a
clean, translated error message — never a raw Shell/HTTP error — and leaves the session's cached
status untouched.

## API

| Route | Method | Description |
| --- | --- | --- |
| `/api/health` | GET | Liveness check |
| `/api/card/status` | GET | Fetches the linked card's live status from Shell |
| `/api/card/block` | POST | Body: `{ "reason": "Lost" \| "Stolen" }`. Submits a reversible temporary block |
| `/api/card/unblock` | POST | Body: `{ "reason"?: "Found" }`. Reverses a temporary block |

## Tests

```bash
npm test    # server unit + integration tests, Shell API mocked
```

20 tests covering: `shellService` happy/error paths, `sessionStore` TTL and log behavior, and
route-level validation → service call → session-update ordering (including that a failed Shell
call leaves cached status unchanged).

## Real API contract (discovered, not assumed)

Shell's public docs describe capabilities but not concrete endpoints/schemas. This was confirmed
by inspecting Shell's own generated SDK ([sdks-io/card-management-php-sdk](https://github.com/sdks-io/card-management-php-sdk))
and validated with live sandbox calls:

- **Auth:** `POST https://api-test.shell.com/v2/oauth/token` — HTTP Basic (`client_id:client_secret`)
  + `grant_type=client_credentials` form body. Returns `access_token` / `expires_in` (as a
  **string**, not a number, in practice).
- **Card details:** `POST https://api-test.shell.com/test/card-management/v1/details` —
  requires `ColCoCode`, `PayerNumber`, **and** `AccountNumber`/`AccountId` (despite docs implying
  the latter is optional when a `CardId`/`PAN` is given, the sandbox rejects the call with
  `400 AccountId/AccountNumber: Required` without it). We resolve the account by first calling
  this endpoint with `AccountNumber` defaulted to the payer number — true for this sandbox
  customer — and cache the real `AccountId`/`AccountNumber` returned for subsequent calls.
- **Update status:** `POST .../card-management/v1/updatestatus`, `TargetStatus: "TemporaryBlock"`
  or `"Unblock"`. **`CardExpiryDate` is required in practice** even when `CardId` is supplied
  (docs suggest it's only needed alongside `PAN`) — we always fetch it from Card Details first.
  This capability is genuinely **asynchronous**: the response is only an accepted
  reference number, not the new status. In sandbox testing, the real status transition took
  **~40-70 seconds** to complete, passing through an intermediate status (e.g. `101 Active
  (Block in progress)`, `102 Blocked Card (Unblock in progress)`) visible only when
  `IncludeIntermediateStatus: true` is set on the details call. The app is built around this
  reality: submit → immediately read back whatever status Shell reports (often still
  in-progress) → the frontend polls every 5s until it settles, rather than pretending the
  action is instantaneous.
- The permanent block / card-cancel action (`TargetStatus: "Block"`) exists in the same endpoint
  but is intentionally never called — out of scope per the plan.

## Known limitations (by design)

- Single seeded demo card, no login, no card search — matches the plan's scope.
- In-memory session store only; restarting the server clears all sessions (the linked card
  itself lives in Shell, not locally, so nothing about the card is lost).
- The "an action is already in progress" guard is per browser session. Since this is a
  single-card demo, two simultaneously open sessions could both attempt to submit an action
  around the same moment; Shell itself rejects the second submission
  ("a Status Update request is already being processed"), and that rejection is surfaced to the
  user as a normal, translated error — it does not corrupt state.
