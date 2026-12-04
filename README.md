# commerse-os

Local B2B order and inventory demonstration. It is a modular monolith: a React shell, one FastAPI codebase, a Celery worker, PostgreSQL, RabbitMQ, and Redis.

This build has the foundation and the core HTTP API. The UI is still a shell. Order publication to RabbitMQ is not implemented, so new orders stay `PENDING` with dispatch status `not_dispatched`. Do not expose this stack to the public internet. It has no authentication.

## Run the demo

```bash
docker compose up --build
```

No `.env` file is required. `make down` stops containers and keeps the database volume.

- App: http://127.0.0.1:3000
- API docs: http://127.0.0.1:8000/docs
- RabbitMQ management: http://127.0.0.1:15672 (`commerse` / `commerse-demo`)

Seeded SKU `LMP-HARBOR-005` has 5 units. Restarting does not insert the seed again.

Creating an order commits it as `PENDING`, then publishes `orders.process_order` to RabbitMQ. A publisher confirm means the broker accepted the message. The worker locks the order and the product rows, then confirms the whole order or rejects it without changing stock. The same task can be delivered more than once; a second delivery does not deduct stock again. If publication fails or is uncertain, the order stays pending and `POST /api/v1/orders/{id}/retry` publishes a new attempt. A crash after the database commit and before a confirmed publish can leave a pending order with no message. There is no outbox.

`GET /api/v1/dashboard/summary` reads Redis for 30 seconds and falls back to PostgreSQL. Cache deletion happens after a successful commit. A Redis outage does not undo that commit. The cache can be stale for up to 30 seconds if a deletion is missed.

## Tests

| Layer | What it proves | Command |
| --- | --- | --- |
| Pytest | PostgreSQL constraints, transactions, idempotency | `make test` |
| Vitest | Component behavior | included in `make test` |
| Cypress smoke | Running demo shell and seeded catalog | `make e2e-smoke` |
| Cypress API | Product, inventory, and order contracts | `make e2e-api` |

Pytest integration tests use a `commerse_test` database on the demo Postgres server. They refuse any other database name. They do not truncate the demo database `commerse`.

`make e2e-smoke` reads the demo at http://127.0.0.1:3000. The demo stack must already be up.

`make e2e-api` starts Compose project `commerse-os-cypress` from [compose.cypress.yaml](compose.cypress.yaml) on http://127.0.0.1:3100. That project has its own volumes. The command does not delete volumes. Do not point those tests at port 3000.

Interactive Cypress, against the demo:

```bash
make e2e-open
```

`CYPRESS_BASE_URL` overrides the Cypress base URL. Headless runs use the Electron browser installed with the Cypress package. Cypress is a frontend devDependency and is not part of `docker compose up`.

Still ahead: worker publication and stock processing, the live back-office screens, and the full Cypress journey plus GitHub Actions.
