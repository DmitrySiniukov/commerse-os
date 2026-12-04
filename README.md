# commerse-os

A local full-stack order and inventory back office. It keeps stock consistent under concurrent orders, processes each order asynchronously, and stays safe when the same message is delivered more than once.

![Overview](docs/screenshots/01-overview.png)

This repository is an engineering portfolio project. It is a local demonstration with no authentication. Do not expose it to a network you do not control.

## Problem and scope

Wholesale operators need one catalog, one stock figure, and one order outcome. A second click, a retried HTTP request, or a redelivered queue message must not sell the same units twice. Payments, accounts, and multiple tenants are out of scope.

## Features

- Product catalog with search, stock adjustments, archive, and movement history.
- Multi-line orders with a server-calculated total stored as decimal strings.
- One idempotency key per logical order, including after an ambiguous response.
- PostgreSQL row locks so an order is confirmed entirely or rejected with stock unchanged.
- RabbitMQ publication after the order commit, with confirmed, failed, or uncertain outcomes.
- A separate Celery worker. Duplicate delivery does not deduct stock twice.
- Manual redispatch for a pending or failed order. Confirmed and rejected orders stay put.
- A Redis dashboard cache that falls back to PostgreSQL and can be up to 30 seconds stale.
- Cypress tests against the API and the browser, including a real broker and worker.

## Architecture

The browser talks only to Nginx. Nginx serves the React application and proxies `/api/` and `/health/` to FastAPI. FastAPI commits the order, then publishes `orders.process_order`. Celery consumes that queue and updates PostgreSQL. Redis stores one dashboard summary. The diagrams and the failure window are in [docs/architecture.md](docs/architecture.md).

```mermaid
flowchart LR
  browser[Browser] --> nginx[Nginx]
  nginx --> api[FastAPI]
  api --> pg[(PostgreSQL)]
  api --> mq[RabbitMQ]
  mq --> worker[Celery]
  worker --> pg
  api --> redis[(Redis)]
  worker --> redis
```

## Stack

Python 3.13, FastAPI, SQLAlchemy, Alembic, Celery, PostgreSQL 16, RabbitMQ 4.4, Redis 7.4, React 19, TypeScript, Vite, TanStack Query, and Cypress. Versions are pinned in Dockerfiles, `uv.lock`, and `package-lock.json`.

## Quick start

Docker is the only required tool.

```bash
docker compose up --build
```

No `.env` file is required. `make down` stops the demo and keeps its volumes.

- Application: http://127.0.0.1:3000
- API docs: http://127.0.0.1:8000/docs
- RabbitMQ management: http://127.0.0.1:15672 (`commerse` / `commerse-demo`)

Seeded SKU `LMP-HARBOR-005` has 5 units. Starting the stack again does not insert the seed a second time.

PostgreSQL, Redis, and AMQP are not published to the host. The published ports bind to `127.0.0.1`.

## Testing

| Check | Command |
| --- | --- |
| Lint, types, Pytest, Vitest, production build, Compose config | `make check` |
| Read-only demo smoke | `make e2e-smoke` |
| Isolated API tests | `make e2e-api` |
| Isolated browser tests | `make e2e-ui` |
| API tests, then browser tests | `make e2e` |
| Live broker path | `cd backend && BROKER_API_URL=http://127.0.0.1:8100 uv run --group dev pytest tests/broker/test_live_path.py` |

Pytest uses a `commerse_test` database and refuses any other name. Cypress API and browser tests use Compose project `commerse-os-cypress` on ports 3100 and 8100. They do not delete the demo volumes.

A clean startup that must not touch the demo uses project `commerse-os-smoke` and [compose.smoke.yaml](compose.smoke.yaml), on ports 3200 and 8200. Only that project may be removed with `down -v`.

GitHub Actions workflow: [.github/workflows/ci.yml](.github/workflows/ci.yml). It is continuous integration only. Hosted Actions has not run until these commits are pushed.

## Engineering decisions

- PostgreSQL is the source of truth. Stock cannot go negative, and an order is all-or-nothing.
- The worker locks the order, reloads that row, then locks products in id order.
- RabbitMQ is at-least-once. Idempotency is the business effect, not a claim of exactly-once delivery.
- The API commits the order before it publishes. If publication fails, the pending order can be retried. There is no outbox.
- The browser reuses one idempotency key until the user explicitly starts another order.
- Redis is a 30-second cache. A cache miss or a cache outage reads PostgreSQL. A cache error does not roll back a committed change.
- The API and the worker are separate processes from one codebase.
- Review and verification agents checked the implementation independently of the coding session. See [docs/case-study.md](docs/case-study.md).

## Limitations

- A crash after commit and before a confirmed publish can leave a pending order with no message. Recovery is manual redispatch.
- If PostgreSQL is down when a final technical failure is recorded, that `FAILED` row is not written.
- Dashboard figures can lag the database by up to 30 seconds.
- There is no authentication, payments, or multi-tenancy. Demo credentials are in Compose and `.env.example` only.
- Confirmed order value is not collected revenue.

## Repository

- `backend/` FastAPI, Celery, Alembic, Pytest
- `frontend/` React back office, Vitest, Cypress
- `docs/` architecture, decisions, case study, and screenshots
- `.github/workflows/ci.yml` quality and integration checks

## Later

Authentication, a transactional outbox, and hosted continuous integration on GitHub are the next decisions. They are not part of this release candidate.

Screenshots of the running application are in [docs/screenshots](docs/screenshots/README.md).
