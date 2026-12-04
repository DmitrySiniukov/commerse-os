# commerse-os implementation plan

This is the living copy of the approved plan. Checklist items are marked only after the corresponding check has been run.


## Current state

Milestones 1 through 5A are in place as a local release candidate. Hosted GitHub Actions has not run. There is no license file; that choice belongs to the repository owner. Orders commit as `PENDING`, then the API publishes `orders.process_order` to RabbitMQ. The separate worker confirms or rejects the order. `POST /orders/{id}/retry` republishes a pending or failed order. The dashboard summary is cached in Redis for 30 seconds. The back office reads those APIs at `/`, `/products`, `/orders`, `/orders/new`, `/orders/:id`, and `/activity`. `GET /api/v1/activity` was added for the activity screen; the approved plan already specified it. The name stays exactly `commerse-os`.

Verified on 4 Dec 2026: `make check` exited 0 (`make lint`, `make typecheck`, `make test`, `make build`, and `docker compose config`). Pytest reported 26 passed and 1 skipped without `BROKER_API_URL`. The live-path test passed against `http://127.0.0.1:8100`. `make e2e-smoke` passed 1 test. `make e2e-api` passed 4 tests. `make e2e-ui` passed 6 browser tests on the isolated stack, including a real confirm, a rejection, an ambiguous create retried with the same key, and redispatch after that stack's RabbitMQ was stopped and started. Demo data stayed at 55 products, 100 orders, and Harbor Signal Lamp stock 5. `npm ci` succeeds on Node 22's npm 10. The TestClient deprecation warning is gone after adding `httpx2`.

Two image/install adjustments were required for the build to succeed:

- The frontend build stage uses `node:22.23.5-bookworm` instead of `node:22.23.5-alpine`. Same Node patch. Alpine's musl image did not install Vite 8's Rolldown native binding through npm.
- The frontend image runs `npm ci`. A direct `ajv` 8 devDependency satisfies the optional peer that conflicted with ESLint's nested `ajv` 6.

The architecture, stack, functional scope, and remaining milestones are unchanged. Do not push unless asked.

## Locked decisions

These defaults keep the POC inside the spec. They are not extra product scope.

- Modular monolith. One backend image runs the API and the Celery worker. No microservices, transactional outbox, WebSockets, auth, payments, Kafka, or Kubernetes.
- Sync FastAPI route handlers and one SQLAlchemy 2.x engine shared by API and worker code. PostgreSQL isolation stays `READ COMMITTED`. Correctness comes from row locks, constraints, and short transactions.
- Idempotency key is a UUID in the create-order JSON body. The browser keeps one key for one logical order. Identical replay returns the existing order with HTTP 200. A different payload for the same key returns HTTP 409. Duplicate product IDs in one order return HTTP 422.
- The order transaction commits before publication. There is no outbox. First create returns HTTP 202 with `dispatch.status` of `confirmed`, `failed`, or `uncertain`. The order stays `PENDING` unless the worker later finishes it.
- Worker treats only `PENDING` for the current `dispatch_attempt` as processable. `CONFIRMED` and `REJECTED` are inventory no-ops. `FAILED` is not auto-processed. `POST /orders/{id}/retry` resets `FAILED` to `PENDING` under a row lock, or republishes a `PENDING` order, then publishes a new attempt. `CONFIRMED` and `REJECTED` return HTTP 409.
- No Celery result backend. Order status lives in PostgreSQL. Redis is cache-aside only.
- Redis caches one dashboard summary key for 30 seconds. Cache errors are logged and ignored. Product and order routes do not read Redis. Readiness depends on PostgreSQL only. Redis and RabbitMQ appear as dependency details and do not by themselves fail `/health/ready`.
- Low stock means `1..5` units. Out of stock means `0`. The API returns `stock_status`. Seeded SKU `LMP-HARBOR-005` ("Harbor Signal Lamp") has exactly 5 units.
- Money is `NUMERIC` in PostgreSQL and `Decimal` in Python, quantized to `0.01` with `ROUND_HALF_UP`. JSON exposes decimal strings. SKUs are trimmed and stored uppercase.
- Dashboard "confirmed order value" is labeled as confirmed order value, never as collected revenue.
- Compose defaults live in [compose.yaml](compose.yaml), so `docker compose up --build` needs no `.env`. [.env.example](.env.example) documents the same demo-only values. Published ports bind to `127.0.0.1`.
- Dependency locks: `uv.lock` for Python and `package-lock.json` for npm. Image tags are the patch pins below, never `latest`, a floating major, a release candidate, or an experimental build.
- Local worker concurrency is 2. Prefetch is 1. Pool is prefork.
- Theme switching, extra charts, rich activity filters, URL-synced filters, and motion are optional and are dropped in that order if time runs out. Correctness, the broker path, and one-command startup are not dropped. Cypress replaces Playwright for browser and API-level end-to-end checks.

## Architecture

```mermaid
flowchart TD
  browser[Browser_3000]
  nginx[Nginx_React]
  api[FastAPI]
  mq[RabbitMQ]
  worker[CeleryWorker]
  init[Alembic_and_seed]
  pg[PostgreSQL]
  redis[Redis]

  browser --> nginx
  nginx -->|"/api and /health"| api
  api -->|SQLAlchemy| pg
  init -->|migrate_and_seed| pg
  api -->|publish_after_commit| mq
  mq -->|consume| worker
  worker -->|atomic_transaction| pg
  api -->|cache_aside| redis
  worker -->|best_effort_invalidate| redis
```

Nginx serves the SPA and proxies `/api/` and `/health/` to the API on the same origin. Swagger stays on the API port. The init container runs once, then API and worker start.

## Repository layout

Match the requested monorepo. Domain modules own models, Pydantic schemas, service functions, and thin routers:

- [backend/app/core](backend/app/core): settings, engine/session, logging, Redis helper, Celery app
- [backend/app/modules/products](backend/app/modules/products), [orders](backend/app/modules/orders), [inventory](backend/app/modules/inventory), [dashboard](backend/app/modules/dashboard), [activity](backend/app/modules/activity)
- [backend/app/tasks/orders.py](backend/app/tasks/orders.py): Celery entrypoint that opens a session and calls the order service
- [backend/app/scripts/seed.py](backend/app/scripts/seed.py)
- [frontend/src/features](frontend/src/features): dashboard, products, orders, activity
- [docs/architecture.md](docs/architecture.md) and [docs/implementation-plan.md](docs/implementation-plan.md)

Business rules and transaction boundaries stay in service functions. Routers parse input, call services, and map errors.

## Database

One Alembic migration creates the five tables, constraints, and indexes. UUID primary keys use `gen_random_uuid()`. Timestamps are `timestamptz` in UTC.

- `products`: `sku` unique, `price NUMERIC(12,2) >= 0`, `stock_quantity >= 0`, `is_active`, timestamps. Indexes on `sku`, `category`, `is_active`, `stock_quantity`.
- `orders`: unique `order_number` from sequence `order_number_seq` formatted `ORD-000001`, unique `idempotency_key`, `request_fingerprint`, `customer_name`, status check (`PENDING`, `CONFIRMED`, `REJECTED`, `FAILED`), `total_amount NUMERIC(14,2) >= 0`, nullable `failure_reason`, timestamps. Two lightweight attempt columns, not a separate table: `dispatch_attempt INTEGER NOT NULL DEFAULT 0` and `processing_attempts INTEGER NOT NULL DEFAULT 0`. Indexes on `status`, `created_at`, `customer_name`.
- `order_items`: FKs to orders and products, `quantity > 0`, `unit_price NUMERIC(12,2) >= 0`, unique `(order_id, product_id)`.
- `inventory_movements`: FK to product, nullable FK to order, signed `quantity_delta`, `reason`, `created_at`. Indexes on `product_id`, `order_id`, `created_at`.
- `order_events`: FK to order, `event_type`, `details JSONB`, `created_at`. Indexes on `order_id`, `event_type`, `created_at`.

Product and order FKs are `ON DELETE RESTRICT`. Archiving sets `is_active = false`. Referenced products are never hard-deleted.

Event types: `order_created`, `dispatch_confirmed`, `dispatch_failed`, `dispatch_uncertain`, `order_confirmed`, `order_rejected`, `order_failed`, `order_redispatched`.

Dispatch event details include `attempt`, a safe `detail`, and a timestamp. Those rows are what the UI reads after a reload. The order payload also includes a `dispatch` projection derived from the latest dispatch event. PostgreSQL remains the source of truth; the projection is not a second store.

`dispatch_attempt` increments in the locked retry/redispatch transaction and is sent in the task message. `processing_attempts` counts worker executions of the current attempt and resets to 0 when the attempt increments. Together they stop a stale failure from overwriting a newer attempt and stop worker-loss redelivery from looping without a bound.

## Order processing

```mermaid
sequenceDiagram
  participant UI as ReactUI
  participant API as FastAPI
  participant DB as PostgreSQL
  participant MQ as RabbitMQ
  participant Worker as CeleryWorker
  participant Cache as Redis

  UI->>API: POST /orders with the same logical idempotency_key
  API->>DB: Insert PENDING order, items, order_created
  API->>DB: Commit
  API->>MQ: Publish process_order with confirm
  alt Confirm received
    API->>DB: Record dispatch_confirmed
    API-->>UI: 202 dispatch confirmed
  else Definite publish failure
    API->>DB: Record dispatch_failed
    API-->>UI: 202 dispatch failed
  else Confirm times out or outcome is ambiguous
    API->>DB: Record dispatch_uncertain
    API-->>UI: 202 dispatch uncertain
  end
  MQ->>Worker: Deliver task, possibly more than once
  Worker->>DB: Fresh session, lock order, lock products by id
  alt Not PENDING or attempt is stale
    Worker->>DB: Commit with no stock change
  else Stock and active checks pass
    Worker->>DB: Deduct stock, movements, CONFIRMED
  else Any item unavailable
    Worker->>DB: REJECTED, preserve stock
  end
  Worker->>Cache: Best-effort invalidation
  Worker->>MQ: Ack
  loop Bounded poll while PENDING
    UI->>API: GET /orders/id
    API->>DB: Read status and dispatch events
    API-->>UI: Current order
  end
```

Publication stays commit-then-publish. The publisher uses Celery/Kombu publisher confirms, not an outbox.

Publisher settings on the API send path:

- `broker_transport_options.confirm_publish = True`
- `confirm_timeout = 3` seconds
- producer `max_retries = 2`, with `interval_start = 0`, `interval_step = 0.2`, `interval_max = 0.5`
- connection timeout 2 seconds
- an 8-second wall-clock budget around the publish call so a dead broker cannot hold the HTTP request

Classification:

- `confirmed`: the broker acknowledgement returned before the budget expired.
- `failed`: the connection was refused or the broker nacked before delivery could be assumed.
- `uncertain`: the confirm timed out, the socket dropped after the publish was attempted, or the 8-second budget expired. A message might already be in the queue. Duplicate delivery stays safe.

The worker consumer is separate from this budget. `broker_connection_max_retries` stays at Celery's default of 100 for the worker so the consumer can reconnect. The API does not inherit an infinite producer retry. `broker_connection_retry_on_startup = True` for the worker.

Each publish and each redispatch writes one dispatch event after the order commit, in its own short transaction. If that event write fails, the response still returns the order id and the classification already known to the API.

Worker transaction, in order:

1. Open a new session. Never reuse a session, connection, or transaction from another task or process.
2. `SELECT orders FOR UPDATE`.
3. If status is not `PENDING`, or `dispatch_attempt` does not match the message, commit and return without touching stock.
4. Increment `processing_attempts`. If it is already above 4 for this attempt, mark `FAILED` in this same transaction, insert `order_failed`, commit, and ack. Do not call `self.retry`.
5. `SELECT products FOR UPDATE` for every item product, ordered by `id`.
6. If any product is inactive or `stock_quantity < quantity`, set `REJECTED`, store a safe `failure_reason`, insert `order_rejected`, and do not insert movements.
7. Otherwise subtract stock, insert negative movements with reason `order_confirmed`, set `CONFIRMED`, insert `order_confirmed`.
8. Commit, then delete the dashboard cache key. A cache failure is logged only.
9. Set a local `lock_timeout` of 5 seconds.

Retry policy:

- Do not use `autoretry_for`.
- `acks_late = True` and `task_reject_on_worker_lost = True`, so a dead worker returns the message to the durable queue.
- Explicit `self.retry` only for transient database and lock errors, `max_retries = 3`, exponential backoff with jitter, maximum delay 30 seconds.
- Insufficient stock is a committed business result, not a retry.
- Worker-loss redelivery resets Celery's `request.retries`. The `processing_attempts` cap of 4 per `dispatch_attempt` is the backstop that acks and stops the loop once PostgreSQL is reachable.
- Prefetch is 1. Compose runs `--pool=prefork --concurrency=2`.

Exhausted technical failure:

1. Roll back the failed processing transaction and close that session.
2. Open a fresh session.
3. Lock the order row and reload status and `dispatch_attempt`.
4. Mark `FAILED` and insert `order_failed` in that same transaction only when status is still `PENDING` and `dispatch_attempt` still equals the message attempt.
5. Do not overwrite `CONFIRMED` or `REJECTED`. Do not overwrite a newer attempt that is still `PENDING`.
6. If this recording transaction cannot reach PostgreSQL, log it and leave the order unchanged. Manual redispatch remains available. A later redelivery can try again until the attempt cap is persisted.

Remaining limitation, to document in the README: until that failure row can be written, a crash loop can redeliver. After the database accepts the cap or the `FAILED` update, redelivery stops. This POC does not claim exactly-once delivery, and it does not add an outbox.

Fingerprint is SHA-256 of normalized customer name plus sorted `product_id:quantity` pairs. Concurrent creates race on the unique idempotency key; the loser reloads the winner and returns 200 or 409. One order row exists.

Authoritative totals are `sum(quantity * current unit price)` at create time. Those unit prices are stored on `order_items`. Later catalog edits do not rewrite snapshots. The worker does not reprice.

## SQLAlchemy process safety

Create the engine once with `pool_pre_ping=True`, `pool_size=5`, and `max_overflow=5`. Do not open connections at import time.

The Celery worker uses the prefork pool. On `worker_process_init`, call `engine.dispose(close=False)` so each child drops inherited pool state without closing sockets still owned by the parent. Each child then opens its own connections. This is the SQLAlchemy 2.x fork guidance.

Every task execution creates a new `Session`, commits only on success, rolls back on exception, and closes the session in `finally`. The failure-recording path uses another new session with the same cleanup. No session is stored on the task instance or shared across forked processes.

## API

Prefix `/api/v1`. Consistent list shape: `items`, `page`, `page_size`, `total`. Default page size 20, maximum 100. Sort fields are whitelisted. Errors use `{ "code", "message", "details" }`.

- Products: list, create, get, patch, archive, inventory adjustment, movement list. Extra read `GET /products/categories` supplies the filter dropdown for paginated data. List filters: search on name or SKU, category, stock status, sort by name, price, stock quantity, created date. Archived products are hidden unless `include_archived=true`. Adjustment takes a non-zero signed delta and a reason, locks the product, rejects a negative result, and writes one movement. Reason for manual changes is `manual_adjustment`. These routes do not require Redis.
- Orders: list, create, get, retry, events. List filters: search on order number or customer name, status, sort by created date, total, status, order number, customer name. Create body: `idempotency_key`, `customer_name`, `items[{product_id, quantity}]`. Response includes the persisted order and `dispatch.status` of `confirmed`, `failed`, or `uncertain`, plus `attempt` and a safe `detail`. Get includes items, current product SKU/name, events, and the derived dispatch projection. These routes do not require Redis.
- `GET /dashboard/summary`: confirmed value and order count for 30 days, active products, low-stock count, daily confirmed value and count, 30-day status counts, recent orders, low-stock products. Cache key `dashboard:summary:v1`. Redis errors fall back to PostgreSQL.
- `GET /activity`: order events joined to order number, filter by `order_id` and `event_type`.
- `GET /health/live` returns process liveness. `GET /health/ready` returns 200 when PostgreSQL answers and includes Redis and RabbitMQ status without failing the check on Redis.

Mutations that change products, stock, or orders delete the dashboard key after commit. A failed delete does not fail the mutation.

OpenAPI and Swagger are served at `/docs` on port 8000.

## Frontend

Vite, React, TypeScript strict, React Router, TanStack Query, TanStack Table, Tailwind, shadcn/ui, Lucide, React Hook Form, Zod, Recharts, Vitest, and Testing Library. Inter is bundled with `@fontsource/inter` so the demo does not call a font CDN. No Redux and no global store.

Visual system: charcoal sidebar (`slate-950`), slate canvas, white cards, blue-600 primary, green confirmed, amber pending, red rejected or failed. Desktop-first, usable down to a narrow laptop width. English copy. Sidebar entries: Overview, Products, Orders, Activity. Top bar: breadcrumbs and a "Local demo" indicator. Theme switching is optional.

Routes, lazy-loaded: `/`, `/products`, `/orders`, `/orders/new`, `/orders/:id`, `/activity`.

- Dashboard: heading, Create Order, four KPI cards, daily confirmed-value chart, status distribution, recent orders, low-stock list.
- Products: debounced search, category and stock filters, sortable paginated table, create/edit dialog, adjustment dialog, archive confirmation, stock badges.
- Orders: search, status filter, table, details with items and timeline, Retry or Redispatch when the status allows it.
- Create order: customer name, searchable selector of active products, dynamic lines, live preview from displayed prices. Preview copy states the server total is authoritative. Do not change stock or show a terminal status before the API and worker say so.
- Activity: timestamp, order number, event type, outcome, details. Basic event-type and order filters are in the mandatory slice. Richer filter UX is optional.

Logical idempotency key:

- Generate one UUID when the user starts a logical order, and keep it in component state and `sessionStorage`.
- Network errors, timeouts, and ambiguous responses retry the same key and the same normalized payload. A second click of Submit does not mint a new key.
- Generate a new key only when the user starts another order, or edits the customer or line items after a submit attempt. A changed payload needs a new key because the server returns 409 for the same key with a different fingerprint.
- An ambiguous failure therefore cannot create a second order. The retry either creates the original order or receives the one the first request already stored.

Bounded polling on the order detail screen, and on the post-submit status panel:

- Every 1 second for the first 15 seconds.
- Every 3 seconds after that.
- Stop automatic polling at about 60 seconds if the order is still `PENDING`.
- Show a clear delayed-processing message, with manual Refresh and Redispatch.
- Stop immediately when the status is `CONFIRMED`, `REJECTED`, or `FAILED`.
- Dispatch `failed` and `uncertain` stay visible after reload because they come from the order events, not from the create-response toast.
- When polling observes a terminal status, invalidate orders, that order, products, dashboard, and activity.

Skeletons, empty states, error states with retry, and toasts are required. A Vite dev proxy to the API is a local convenience only. The demo path is Nginx. No WebSockets.

## Compose, images, and seed

Pins verified against official Docker library tags on 4 Dec 2026. All listed images publish `linux/amd64` and `linux/arm64`. No `platform: linux/amd64` override, so Docker Desktop on Apple Silicon does not force emulation.

- API and worker base: `python:3.13.18-slim-bookworm`
- Frontend build: `node:22.23.5-bookworm` (Node 22 Jod). Alpine was replaced after Rolldown's musl binding failed to install. See Current state.
- Frontend runtime: `nginx:1.30.8-alpine` (stable line, not mainline 1.31)
- `postgres:16.16-alpine`
- `redis:7.4.12-alpine`
- `rabbitmq:4.4.1-management-alpine` with a dedicated `commerse` user

Compatibility chosen for this set:

- Celery 5.7.0, the current stable release, supports CPython 3.13 and requires Kombu 5.7.x. Kombu 5.7's pyamqp transport supports `confirm_publish` and RabbitMQ 4.x.
- RabbitMQ 4.4.1 is the current supported 4.x release. The POC uses a durable classic queue and persistent messages.
- SQLAlchemy 2.x and psycopg 3 support PostgreSQL 16 and Python 3.13.
- Redis is not a Celery broker or result backend. redis-py only uses Redis 7.4 as the dashboard cache.
- Nginx only serves the built SPA and proxies `/api/` and `/health/`.

At scaffold time, lock Celery 5.7.0, Kombu 5.7.x, and the other Python and npm packages to current stable releases compatible with these pins. If a patch tag has been rebuilt when implementation starts, stay on the newest patch of the same minor version and record the substitution in the implementation plan. Do not jump majors and do not use a release candidate.

Named volumes for Postgres and RabbitMQ. No host ports for Postgres, Redis, or AMQP. The demo Compose file does not bind-mount source into the containers, which avoids Docker Desktop file-sharing failures. Healthchecks use a `start_period` long enough for RabbitMQ (about 40 seconds) and Postgres (about 10 seconds). API and worker `depends_on` the healthy dependencies and `init` with `service_completed_successfully`. Worker `stop_grace_period` is 30 seconds so an in-flight task can ack. Restart policy is `unless-stopped` for long-running services and `no` for `init`.

`init` waits for a healthy database, runs `alembic upgrade head` and `python -m app.scripts.seed`, then exits. Worker command: `celery -A app.core.celery_app:celery_app worker --loglevel=info --pool=prefork --concurrency=2 --prefetch-multiplier=1`. Frontend proxies to `http://api:8000` and uses `try_files` for client routes.

Local URLs:

- App: `http://localhost:3000`
- Swagger: `http://localhost:8000/docs`
- RabbitMQ management: `http://localhost:15672`

Seed is deterministic (`random.Random(42)` and UUID v5 natural keys) and skips entirely when `LMP-HARBOR-005` already exists. It inserts final stock, not a second deduction pass: about 55 fictional wholesale products, at least five low or zero stock, about 100 orders across the previous 30 days, items, movements for confirmed historical orders, and matching events. Historical rows are inserted already `CONFIRMED` or `REJECTED`.

Demo credentials are local and documented as unsafe on a public network. README states that authentication is intentionally absent.

## Tests and CI

Backend pytest against real PostgreSQL. Concurrency tests use separate sessions or connections, not SQLite.

Existing checks:

- Product create, duplicate SKU, validation, adjustment that would go negative, adjustment success and movement row.
- Order create, server-side total, duplicate line rejection, idempotent replay, fingerprint conflict.
- Worker success, insufficient stock with unchanged quantities, multi-item all-or-nothing, second delivery does not deduct again.
- Two concurrent orders against `stock_quantity = 5` that cannot both succeed. Final stock is non-negative and matches the single winner.
- Dashboard cache hit and invalidation after a mutation, plus a forced Redis failure that still returns database data for the dashboard.

Additional acceptance checks:

- Two concurrent HTTP creates with the same idempotency key and payload insert one order.
- A frontend test rejects the first submit with a network error and submits again. Both requests carry the same idempotency key and normalized payload. Editing the payload after that failure sends a new key.
- After an order is `CONFIRMED`, the failure recorder for the old `dispatch_attempt` leaves it `CONFIRMED` and does not add a conflicting failure event.
- A concurrent inventory adjustment and order processing against the same product cannot leave negative stock. The check constraint and the row locks both hold.
- With Redis unreachable, product create, inventory adjustment, and order create still succeed.
- Publication to an unreachable broker returns within the 8-second budget, leaves a `PENDING` order, and records `dispatch_failed` or `dispatch_uncertain`.
- After the real broker is available, redispatch of that original order is consumed by a separate Celery worker and reaches a terminal status. This test uses RabbitMQ and a worker process, not eager mode.

CI in [.github/workflows/ci.yml](.github/workflows/ci.yml): Ruff, pytest with Postgres, Redis, and RabbitMQ service containers, the live broker test, npm ci, ESLint, tsc, Vitest, Vite build, and `docker compose config`. No deploy pipeline.

Frontend also keeps the production build, Zod form tests, and an order status rendering test.

Manual smoke, required before calling the release done: clean `docker compose up --build`, check seed and dashboard, adjust stock, place a multi-item order, watch `PENDING` become terminal, confirm stock and metrics, reject an order for `LMP-HARBOR-005` without partial deduction, restart and confirm no duplicate seed. Browser verification uses the running app. Screenshots in [docs/screenshots](docs/screenshots) are captured only after that smoke test. Cypress is the browser and same-origin API runner. `make e2e-smoke` reads the demo. `make e2e-api` uses project `commerse-os-cypress` and does not delete demo volumes.

## Milestones and exit checks

Work in this order. Each milestone is verified before the next one starts. If time runs short, simplify optional UI before cutting a correctness or startup requirement.

1. Foundation. Pinned Compose stack, health endpoints, fork-safe engine, migration including attempt columns, and idempotent seed. Exit when `docker compose up --build` serves `/health/ready` and seeded products are readable.
2. Core backend plus the Cypress foundation. Product catalog, inventory adjustments, order create/list/get, validation, pagination, and idempotency, including the concurrent same-key HTTP test. Cypress is installed with a read-only demo smoke test and API tests that run on an isolated Compose project. Exit when those API tests pass on PostgreSQL and the Cypress commands that exist have been run. Publication stays `not_dispatched` until milestone 3.
3. Background processing and API-level integration. Publisher confirms and the bounded publish budget, prefork worker at concurrency 2, transactional stock processing, attempt-scoped failure handling, redispatch, dashboard cache, and Redis-down fallback. Cover the live RabbitMQ, Celery, PostgreSQL, and Redis behavior with integration tests. Exit when a separate worker confirms or rejects an order and the stale-failure and negative-stock races pass.
4. Frontend and browser journeys. Shell and all six routes on live API data, one key per logical order, bounded polling, reload-safe dispatch errors, and the visual system above. Cypress covers the critical user journeys that the UI actually implements.
5. Quality and release. Cypress regression suite, GitHub Actions, responsive pass, Compose smoke test, and [docs/architecture.md](docs/architecture.md). Exit when the definition of done is checked against observed behavior. Anything not verified stays listed as unverified.

Revised checklist:

- [x] Compose starts from a clean tree with pinned images, migrates, and seeds without a hand-written `.env`
- [x] Products and inventory adjustments persist, and stock cannot go negative
- [x] One logical order uses one idempotency key across browser retries
- [x] Concurrent identical creates insert one order
- [x] Commit-then-publish returns `confirmed`, `failed`, or `uncertain` within 8 seconds
- [x] A separate concurrency-2 worker processes the task exactly once for stock
- [x] A stale technical failure cannot overwrite `CONFIRMED` or `REJECTED`
- [x] Redis loss does not block catalog or order operations
- [x] Redispatch after the broker is back processes the original pending order
- [x] The UI polls on the 1s / 3s / 60s schedule and still shows dispatch errors after reload
- [x] Critical tests, the production frontend build, and the README match what was actually run

Local commits, one per completed milestone, happen only as implementation proceeds. No force-push and no remote push.

## Mandatory versus optional

Mandatory: catalog and orders, PostgreSQL, migrations, seed, RabbitMQ 4.4, Celery, publisher confirms, atomic idempotent stock processing, attempt-scoped failure handling, Redis dashboard cache with a database fallback, the acceptance checks above, frontend typecheck and production build, one-command Compose, README, and architecture doc.

Optional, cut in this order: theme switch, extra charts, advanced activity filters, URL-synced table state, animation.

## Risks

- Commit-then-publish can leave `PENDING` orders, and an uncertain confirm may already have queued the message. Mitigation is idempotent processing, dispatch events, and redispatch. This remains a documented POC limit.
- Worker-loss redelivery resets Celery's retry counter. The database attempt cap stops the loop only after PostgreSQL accepts that write.
- Deadlocks if product locks are unordered. Mitigation is `ORDER BY id` and a short lock timeout.
- Seed drift if historical movements are applied again on boot. Mitigation is final-state insert plus a natural-key skip.
- First Docker build is slow. Healthchecks, `init`, and image-contained code keep Docker Desktop startup ordered afterward.
- Time. Optional UI is dropped before any mandatory workflow.

## Assumptions

- Reviewers run Docker Desktop or an equivalent Compose v2 engine on ARM64 or AMD64.
- Demo data, company names, and customers are fictional.
- Display currency formatting is USD-style grouping of the stored decimal. There is no FX or tax.
- A single warehouse and a single operator are implied by the omitted auth model.
- Manual adjustments of archived products are allowed and audited. Archived products cannot be added to new orders.

## Timebox

The supervised budget remains about 8–10 hours. The vertical slice order is Compose and database init, then catalog and inventory, then order creation and asynchronous processing, then the functional React UI, then critical correctness tests and documentation. The frontend stays polished enough for a portfolio screenshot. Optional UI is the only planned cut.
