# RelayDock

**RelayDock** is a self-hosted Webhook Flight Recorder, Retry Buffer, and Async Queue Inspector for engineering teams. It ingests inbound webhooks with raw-byte HMAC-SHA256 verification and atomic idempotency deduplication, persists immutable delivery attempt logs in MySQL 8.0, executes resilient exponential-backoff retries via Celery 5 + Redis 7, and provides an Industrial Neubrutalist Control-Room UI for live telemetry, payload diffing, and manual replay.

## Live Interactive Browser Demo

Explore the zero-login interactive control room right in your browser: **[https://kyoo12.github.io/relaydock-webhook-ledger/](https://kyoo12.github.io/relaydock-webhook-ledger/)**

- **Zero-Setup Browser Sandbox (`--mode demo`)**: Pre-loads a real 180-event, 90-day European webhook dataset into `localStorage` so you can filter pipelines, inspect multi-attempt delivery traces, edit JSON override payloads with live schema-mutation chips, trigger `Flaky 503 -> Recover on #3` simulations, and reset state in one click.
- **Full 5-Container Production Topology (`docker compose up -d --build`)**: Runs the complete Gunicorn/Flask 3 REST API, MySQL 8.0 (`DATETIME(3)` + InnoDB row locking), Redis 7 broker, Celery 5 worker pool, and Nginx 1.27 reverse-proxy SPA locally.

![Live Celery Retry-to-Recovery Demo](docs/screenshots/09-live-retry-recovery.gif)

---

## Key Features

- **Raw-Byte HMAC-SHA256 Verification**: Validates `X-RelayDock-Signature` (`sha256=<hex>`) against exact inbound HTTP request bytes via constant-time `hmac.compare_digest` before enqueuing work. Invalid signatures are recorded as `REJECTED_SIGNATURE` for audit visibility without entering the retry queue.
- **Atomic Idempotency Deduplication**: Enforces `UNIQUE(endpoint_id, idempotency_key)` on `X-Idempotency-Key` (falling back to SHA-256 of the raw body) so concurrent duplicate deliveries return HTTP `200` with the existing `eventId` and `status`.
- **Commit-Before-Enqueue Celery Retry Buffer**: Commits webhook events to MySQL 8.0 before dispatching to Redis/Celery. Failed deliveries schedule bounded exponential backoff (`min(2^attempt, 60)` seconds: 2s, 4s, 8s, 16s, 32s, 60s) up to `max_retries`, then transition cleanly to `DEAD_LETTER`.
- **Flight-Recorder Inspector & Override Replay**: Inspect every `DeliveryAttempt` (`AUTO_INGEST`, `CELERY_RETRY`, `MANUAL_REPLAY`), response status, latency, Celery task ID, request headers, and raw vs. transformed payloads. Edit JSON payloads inline and trigger a fresh manual replay with cross-component pending locks.
- **Built-in Chaos Simulator**: Fire realistic European SaaS payloads (`healthy_200`, `flaky_recover_on_3`, `permanent_500_dlq`, `slow_timeout`, `invalid_signature`) through the real ingestion and Celery pipeline to verify downstream resilience.

---

## Tech Stack

- **API**: Python 3.12, Flask 3.x, Gunicorn (`2` workers x `8` threads), SQLAlchemy 2.0, `PyMySQL`, `cryptography`, `httpx`
- **Async Queue**: Celery 5, Redis 7 (`redis:7-alpine`)
- **Database**: MySQL 8.0 (`utf8mb4` / `utf8mb4_unicode_ci`, InnoDB, `DATETIME(3)` millisecond precision)
- **Frontend**: React 19, TypeScript (strict), Vite, Tailwind CSS, `lucide-react`, served behind Nginx 1.27
- **Orchestration**: Docker Compose (`name: relaydock`)

---

## Prerequisites

- **Docker Engine** 24+ and **Docker Compose** v2 (`docker compose`)
- Available host ports:
  - `5173` — Control-Room Web UI (`relaydock-web`)
  - `5000` — Flask REST API (`relaydock-api`)
  - `3307` — MySQL 8.0 (`relaydock-mysql`)
  - `6380` — Redis 7 (`relaydock-redis`)

---

## Quick Start

1. **Create environment file (optional — safe dev defaults are built into `docker-compose.yml`):**

   ```bash
   cp .env.example .env
   ```

2. **Build and start the 5-container stack:**

   ```bash
   docker compose up -d --build
   ```

3. **Verify all 5 containers are healthy:**

   ```bash
   docker compose ps
   ```

   Expected containers:
   - `relaydock-mysql` (`healthy`)
   - `relaydock-redis` (`healthy`)
   - `relaydock-api` (`healthy`)
   - `relaydock-worker` (`healthy`)
   - `relaydock-web` (`healthy`)

4. **Verify API & proxy health:**

   ```bash
   curl -s http://localhost:5000/api/v1/health
   curl -s http://localhost:5173/api/v1/health
   ```

5. **Open the Control-Room UI:**

   Navigate to [http://localhost:5173](http://localhost:5173). Three clean pipelines are bootstrapped on first startup (`payments-mollie-eu`, `crm-hubspot-sync`, `erp-invoice-bridge`) with zero historical mock events.

---

## Demo Data Seeding (90-Day Telemetry) & Interface Previews

To populate the running MySQL 8.0 `relaydock` database with a deterministic 90-day European operational ledger (`180` webhook events across `4` active EU pipelines, covering first-attempt deliveries, flaky Celery backoff recoveries, schema-override manual replays, dead-letter exhaustions, and rejected HMAC signatures):

```bash
docker compose exec api python -m app.seed_history --reset
```

### Control-Room Ledger (`01`)

![RelayDock Control-Room Ledger](docs/screenshots/01-control-room-ledger.png)

### Flight-Recorder, Schema Diff, Chaos Simulator & Pipelines (`02`–`08`)

| Flight-Recorder Attempt Stepper (`02`) | Payload Override & Schema Diff (`03`) |
|---|---|
| ![Flight-Recorder Attempt Stepper](docs/screenshots/02-flight-recorder-trace.png) | ![Payload Override & Schema Diff](docs/screenshots/03-payload-override-diff.png) |

| Webhook Chaos Simulator Modal (`04`) | One-Time Signing Secret Ticket (`05`) |
|---|---|
| ![Webhook Chaos Simulator Modal](docs/screenshots/04-chaos-simulator-modal.png) | ![One-Time Signing Secret Ticket](docs/screenshots/05-pipelines-secret-ticket.png) |

| HMAC-SHA256 Security & Headers (`06`) | Dead-Letter Queue & KPI Invariance (`07`) |
|---|---|
| ![HMAC-SHA256 Security & Headers](docs/screenshots/06-security-headers-tab.png) | ![Dead-Letter Queue & KPI Invariance](docs/screenshots/07-dead-letter-filtered.png) |

| Responsive Mobile Control Room (`08`) | Mobile Viewport Highlights |
|---|---|
| <img src="docs/screenshots/08-mobile-control-room.png" alt="Responsive Mobile Control Room" width="280" /> | Compact non-sticky mobile masthead, zero horizontal page overflow, stacked Neubrutalist KPI cards, and full-viewport modal Flight-Recorder trace overlay on narrow screens. |

---

## Architecture Overview

### 1. Container & Network Topology

All services communicate over the `relaydock-net` bridge network. `relaydock-web` (Nginx) serves the compiled React SPA and proxies `/api/` to `http://api:5000/api/`. Gunicorn runs `app.bootstrap` once before forking workers, and Celery workers deliver outbound webhooks asynchronously using internal service DNS (`http://api:5000/api/v1/simulator/receiver` by default).

```mermaid
flowchart LR
    Browser["Browser / Operator UI"] -->|":5173 HTTP"| Web["relaydock-web<br/>Nginx 1.27 + React 19 SPA<br/>(:80)"]
    Producer["External Webhook Producer"] -->|":5000 POST /api/v1/ingest/:slug"| Api
    Web -->|"/api/* proxy"| Api["relaydock-api<br/>Gunicorn 2w x 8t + Flask 3<br/>(:5000)"]

    Api -->|"SQLAlchemy 2.0 (PyMySQL)"| MySQL[("relaydock-mysql<br/>MySQL 8.0<br/>(:3306 / host :3307)")]
    Api -->|".delay() post-commit"| Redis[("relaydock-redis<br/>Redis 7 Broker & Backend<br/>(:6379 / host :6380)")]

    Redis -->|"BRPOP / Celery 5"| Worker["relaydock-worker<br/>Celery Worker (concurrency=4)"]
    Worker -->|"Row lock + DeliveryAttempt log"| MySQL
    Worker -->|"HTTP POST (timeout_ms)"| Target["Downstream Target URL<br/>(or Simulator Receiver on api:5000)"]
```

### 2. Webhook Event Lifecycle & State Machine

```mermaid
stateDiagram-v2
    [*] --> REJECTED_SIGNATURE : HMAC-SHA256 mismatch\n(401, 0 tasks enqueued)
    [*] --> PENDING : Valid HMAC committed\n(202, AUTO_INGEST enqueued)

    PENDING --> PROCESSING : Worker acquires row lock\n& increments attempt_count

    PROCESSING --> DELIVERED : HTTP 2xx\n(delivered_at set, next_retry_at=null)
    PROCESSING --> RETRYING : HTTP >= 300 or timeout\nand attempt_count < max_retries\n(backoff = min(2^attempt, 60)s)
    PROCESSING --> DEAD_LETTER : HTTP >= 300 or timeout\nand attempt_count >= max_retries

    RETRYING --> PROCESSING : Celery countdown fires\n(trigger_source = CELERY_RETRY)

    DELIVERED --> PENDING : Manual Replay\n(optional transformed_payload)
    RETRYING --> PENDING : Manual Replay\n(stale CELERY_RETRY ignored)
    DEAD_LETTER --> PENDING : Manual Replay\n(executes 1 fresh MANUAL_REPLAY)
```

---

## Project Structure

```text
relaydock/
├── .github/
│   └── workflows/
│       └── pages.yml               # Automated GitHub Pages browser-sandbox deploy
├── docker-compose.yml              # 5-service Compose stack (name: relaydock)
├── .env.example                    # Safe local configuration defaults
├── .gitignore
├── LICENSE                         # MIT License
├── README.md
├── docker/
│   └── mysql-init/
│       └── 01-test-db.sql          # Creates relaydock_test DB & grants for pytest
├── backend/
│   ├── Dockerfile
│   ├── entrypoint.sh               # Runs python -m app.bootstrap before Gunicorn
│   ├── requirements.txt
│   ├── wsgi.py
│   ├── pytest.ini
│   ├── app/                        # Flask blueprints, SQLAlchemy models, Celery tasks
│   └── tests/                      # Pytest suite executed against MySQL 8 relaydock_test
└── frontend/
    ├── Dockerfile                  # Multi-stage Node 22 build -> Nginx 1.27 runtime
    ├── nginx.conf                  # /api/ proxy + SPA fallback
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts
    └── src/                        # Industrial Neubrutalist Control-Room UI, Flight-Recorder & Simulator
```

---

## Environment Variables

| Variable | Description | Default |
|---|---|---|
| `MYSQL_DATABASE` | Primary MySQL schema | `relaydock` |
| `MYSQL_USER` | Application MySQL user | `relaydock` |
| `MYSQL_PASSWORD` | Application MySQL password | `relaydock_dev` |
| `MYSQL_ROOT_PASSWORD` | MySQL root password | `relaydock_root` |
| `DATABASE_URL` | SQLAlchemy runtime DSN | `mysql+pymysql://relaydock:relaydock_dev@mysql:3306/relaydock?charset=utf8mb4` |
| `TEST_DATABASE_URL` | SQLAlchemy pytest DSN (`relaydock_test`) | `mysql+pymysql://relaydock:relaydock_dev@mysql:3306/relaydock_test?charset=utf8mb4` |
| `REDIS_URL` | Redis connection URL | `redis://redis:6379/0` |
| `CELERY_BROKER_URL` | Celery broker URL | `redis://redis:6379/0` |
| `CELERY_RESULT_BACKEND` | Celery result backend URL | `redis://redis:6379/1` |
| `SIMULATOR_RECEIVER_URL` | Downstream URL for bootstrapped pipelines | `http://api:5000/api/v1/simulator/receiver` |
| `DEFAULT_TARGET_URL` | Fallback target URL alias | `http://api:5000/api/v1/simulator/receiver` |
| `VITE_API_PROXY_TARGET` | API upstream target for frontend proxy | `http://api:5000` |
| `RELAYDOCK_SECRET_MOLLIE` | Dev HMAC secret for `payments-mollie-eu` | `whsec_mollie_eu_dev_9f8a7b6c5d4e3f2a` |
| `RELAYDOCK_SECRET_HUBSPOT` | Dev HMAC secret for `crm-hubspot-sync` | `whsec_hubspot_crm_dev_1c2d3e4f5a6b7c8d` |
| `RELAYDOCK_SECRET_EXACT` | Dev HMAC secret for `erp-invoice-bridge` | `whsec_exact_erp_dev_4b5c6d7e8f9a0b1c` |

---

## Bootstrapped Pipelines

When `endpoints` is empty at startup, `app.bootstrap` idempotently seeds:

| Slug | Name | Provider Type | Max Retries | Timeout |
|---|---|---|---|---|
| `payments-mollie-eu` | Mollie EU Payment Settlement | `mollie` | `5` | `5000 ms` |
| `crm-hubspot-sync` | HubSpot CRM Contact Lifecycle | `hubspot` | `5` | `5000 ms` |
| `erp-invoice-bridge` | EU ERP Ledger & Invoice Sync | `exact` | `5` | `5000 ms` |

---

## API & HMAC-SHA256 Usage

All API routes are mounted under `/api/v1`.

### Endpoints Summary

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/v1/health` | Live MySQL `SELECT 1`, Redis `PING`, and active Celery worker count |
| `POST` | `/api/v1/ingest/<slug>` | Ingest signed webhook with idempotency deduplication |
| `GET` | `/api/v1/events` | Paginated event ledger (`status`, `endpointSlug`, `search`, `limit`, `offset`) + KPI metrics |
| `GET` | `/api/v1/events/<event_id>` | Full event detail, headers, payloads, and `attempts[]` |
| `POST` | `/api/v1/events/<event_id>/replay` | Manual replay with optional `{ "overridePayload": { ... } }` |
| `GET` | `/api/v1/endpoints` | List configured webhook pipelines (secrets masked) |
| `POST` | `/api/v1/endpoints` | Create a webhook pipeline |
| `PATCH` | `/api/v1/endpoints/<id>` | Update `name`, `providerType`, `targetUrl`, `maxRetries`, `timeoutMs`, or `isActive` |
| `POST` | `/api/v1/simulator/emit` | Emit a signed or tampered test webhook through real ingestion |
| `POST` | `/api/v1/simulator/receiver` | Configurable downstream receiver (`healthy_200`, `flaky_recover_on_3`, `permanent_500_dlq`, `slow_timeout`) |

### Signing & Sending a Webhook (`POST /api/v1/ingest/<slug>`)

RelayDock computes the signature over the **exact raw UTF-8 request bytes**:

```text
X-RelayDock-Signature: sha256=<hmac_sha256_hex(signing_secret, raw_body_bytes)>
```

Example using Python + `curl`:

```bash
python3 - <<'EOF'
import hashlib, hmac, json, urllib.request, uuid

secret = b"whsec_mollie_eu_dev_9f8a7b6c5d4e3f2a"
body = json.dumps({
    "eventType": "payment.settled",
    "paymentId": "tr_WDqYK6vllg",
    "amount": {"currency": "EUR", "value": "149.00"}
}, separators=(",", ":")).encode("utf-8")

sig = "sha256=" + hmac.new(secret, body, hashlib.sha256).hexdigest()

req = urllib.request.Request(
    "http://localhost:5000/api/v1/ingest/payments-mollie-eu",
    data=body,
    method="POST",
    headers={
        "Content-Type": "application/json",
        "X-Idempotency-Key": str(uuid.uuid4()),
        "X-RelayDock-Signature": sig,
    },
)
with urllib.request.urlopen(req) as resp:
    print(resp.status, resp.read().decode())
EOF
```

### Triggering a Chaos Simulation

```bash
curl -s -X POST http://localhost:5000/api/v1/simulator/emit \
  -H "Content-Type: application/json" \
  -d '{
    "endpointSlug": "payments-mollie-eu",
    "eventType": "payment.paid",
    "behaviorMode": "flaky_recover_on_3"
  }'
```

### Manual Replay with Payload Override

```bash
curl -s -X POST http://localhost:5000/api/v1/events/<event_id>/replay \
  -H "Content-Type: application/json" \
  -d '{
    "overridePayload": {
      "eventType": "payment.settled",
      "amount": { "currency": "EUR", "value": "199.00" },
      "patched": true
    }
  }'
```

*(Note: Events with status `REJECTED_SIGNATURE` return `422 Unprocessable Entity` on replay, and events currently `PROCESSING` return `409 Conflict`.)*

---

## Testing & Verification

### Backend `pytest` (against real MySQL 8 `relaydock_test`)

```bash
docker compose exec -T api pytest
```

### Frontend Typecheck & Production Build

```bash
cd frontend
npx tsc --noEmit
npm run build
```

---

## Troubleshooting

- **MySQL initialization (`relaydock_test` missing)**: `docker/mysql-init/01-test-db.sql` runs only on first volume creation. If an older volume exists without `relaydock_test`, reset with `docker compose down -v && docker compose up -d --build`.
- **Celery workers report `0` in `/api/v1/health`**: Check `docker compose logs worker` and verify `CELERY_TASK_ALWAYS_EAGER` is `False` and `redis` is healthy.
- **Worker fails to reach downstream simulator**: Ensure `SIMULATOR_RECEIVER_URL` uses `http://api:5000/api/v1/simulator/receiver` (Docker service DNS) rather than `localhost`.

---

## License

Released under the [MIT License](LICENSE). Copyright (c) 2026 Aelon Farkash (Pixel & Mesh).
