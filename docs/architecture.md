# Architecture

commerse-os is a local modular monolith. The API and the Celery worker are separate processes built from one backend image. PostgreSQL is the source of truth. RabbitMQ delivers order-processing tasks. Redis caches the dashboard summary for 30 seconds.

This is a functional proof of concept. It does not provide exactly-once delivery, and it is not a certified production system.

## System

```mermaid
flowchart TD
  browser[Browser]
  nginx[Nginx]
  api[FastAPI]
  mq[RabbitMQ]
  worker[CeleryWorker]
  pg[PostgreSQL]
  redis[Redis]

  browser --> nginx
  nginx --> api
  api --> pg
  api -->|publish after commit| mq
  mq --> worker
  worker --> pg
  api --> redis
  worker --> redis
```

## Successful order

```mermaid
sequenceDiagram
  participant UI as Client
  participant API as FastAPI
  participant DB as PostgreSQL
  participant MQ as RabbitMQ
  participant Worker as CeleryWorker

  UI->>UI: Keep one idempotency key
  UI->>API: POST /orders
  API->>DB: Save PENDING order and items
  API->>DB: Commit
  API->>MQ: Publish process_order
  MQ-->>API: Publisher confirm
  API-->>UI: 202 dispatch confirmed
  MQ->>Worker: Deliver task
  Worker->>DB: Lock and reload the order, then lock products
  Worker->>DB: Deduct stock and set CONFIRMED
  Worker->>DB: Commit
  UI->>API: Poll until the status is terminal
```

The publisher confirm means the broker accepted the message. It does not mean the worker has finished.

## Order status

```mermaid
flowchart TD
  pending[PENDING]
  confirmed[CONFIRMED]
  rejected[REJECTED]
  failed[FAILED]

  pending -->|stock available| confirmed
  pending -->|stock or product unavailable| rejected
  pending -->|technical retries exhausted| failed
  failed -->|retry| pending
  pending -->|redispatch| pending
```

`CONFIRMED` and `REJECTED` are not redispatched. A stale failure cannot overwrite them.

## Duplicate delivery

RabbitMQ delivery is at-least-once. The worker locks the order row with `populate_existing`, so SQLAlchemy reloads the committed status instead of reusing a stale identity-map object. Processing continues only while the order is `PENDING` for the message's `dispatch_attempt`. A second delivery sees a terminal status or a newer attempt and does not deduct stock again.

## Publication failure

The order transaction commits before publication. If the broker is down, the order stays `PENDING`, the response says `failed` or `uncertain`, and an order event records that outcome. `POST /orders/{id}/retry` advances the attempt and publishes again. There is no transactional outbox. A crash after commit and before a confirmed publish can leave a pending order with no message until someone retries it.

## Back office

```mermaid
flowchart LR
  Browser[React back office] --> Nginx
  Nginx --> API[FastAPI]
  API --> DB[(PostgreSQL)]
  API --> Redis[(Redis cache)]
```

Nginx serves the SPA and proxies `/api/` and `/health/`. Routes are `/`, `/products`, `/orders`, `/orders/new`, `/orders/:id`, and `/activity`. TanStack Query is the server cache. Forms use React Hook Form and Zod. The browser keeps one idempotency key per logical order in `sessionStorage` and reuses the original payload after a network failure. A new key is created only when the user confirms a new order. Order detail polls `PENDING` every 1 second for 15 seconds, then every 3 seconds, and stops near 60 seconds or on a terminal status. It does not poll while the document is hidden. Dispatch `confirmed` is shown as "Broker accepted". A dispatch event from an older attempt is not presented as the result of the current attempt. Dashboard numbers can lag PostgreSQL by the 30-second Redis TTL. `GET /activity` returns only persisted events joined to the order number.

## Failure recovery

```mermaid
flowchart TD
  commit[Order committed PENDING]
  publish{Publish outcome}
  pending[PENDING order remains]
  retry[POST /orders/id/retry]
  worker[Worker processes the original order]

  commit --> publish
  publish -->|failed or uncertain| pending
  pending --> retry
  retry --> worker
```

The same order id, item snapshots, and idempotency key stay in place. A duplicate delivery after recovery does not deduct stock twice.

## Continuous integration

```mermaid
flowchart LR
  backend[Backend job]
  frontend[Frontend job]
  stack[Disposable Compose project]
  cypress[Cypress and live broker test]

  backend --> pytest[Pytest on PostgreSQL]
  frontend --> npm[npm ci, lint, types, Vitest, build]
  stack --> cypress
```

GitHub Actions runs three jobs on pull requests and pushes to `main`, and on manual dispatch. The integration job starts Compose project `commerse-os-cypress` on the runner, runs the real worker path and the Cypress suites, and deletes that project's volumes when the job ends. There is no deployment job. Hosted Actions has not been executed until the repository is pushed.
