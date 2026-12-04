# commerse-os

Local B2B order and inventory demonstration. It is a modular monolith: a React back office, one FastAPI codebase, a Celery worker, PostgreSQL, RabbitMQ, and Redis.

Do not expose this stack to the public internet. It has no authentication. It does not provide exactly-once delivery.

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

`GET /api/v1/dashboard/summary` reads Redis for 30 seconds and falls back to PostgreSQL. Cache deletion happens after a successful commit. A Redis outage does not undo that commit. The cache can be stale for up to 30 seconds if a deletion is missed. The overview says so. Refreshing the page asks the API again; it does not bypass a still-valid Redis entry.

`GET /api/v1/activity` lists persisted order events with the order number. Filters are `order_id` and `event_type`.

The back office is served by Nginx at `/`, `/products`, `/orders`, `/orders/new`, `/orders/:id`, and `/activity`. TanStack Query holds server data. A logical order keeps one idempotency key in `sessionStorage`. A network failure or an uncertain response retries that same key and payload. A changed payload after an ambiguous response asks before starting a new key. Order detail polls a pending order every second for 15 seconds, then every 3 seconds, and stops around 60 seconds or as soon as the status is terminal. Polling pauses while the tab is hidden. `Broker accepted` means the broker took the message. It is not an order confirmation. Confirmed and rejected orders cannot be redispatched.

## Tests

| Layer | What it proves | Command |
| --- | --- | --- |
| Pytest | PostgreSQL constraints, transactions, idempotency | `make test` |
| Vitest | Component behavior | included in `make test` |
| Cypress smoke | Read-only demo shell and seeded catalog | `make e2e-smoke` |
| Cypress API | Product, inventory, and order contracts on an isolated stack | `make e2e-api` |
| Cypress browser | Product, order, dashboard, and redispatch journeys on that same stack | `make e2e-ui` |

Pytest integration tests use a `commerse_test` database on the demo Postgres server. They refuse any other database name. They do not truncate the demo database `commerse`.

`make e2e-smoke` reads the demo at http://127.0.0.1:3000. The demo stack must already be up.

`make e2e-api` and `make e2e-ui` start Compose project `commerse-os-cypress` from [compose.cypress.yaml](compose.cypress.yaml) on http://127.0.0.1:3100. That project has its own volumes. The commands do not delete volumes. Do not point those tests at port 3000. `make e2e` runs the isolated API suite and then the isolated browser suite. The live broker test is `BROKER_API_URL=http://127.0.0.1:8100 uv run --group dev pytest tests/broker/test_live_path.py` from `backend/`.

Interactive Cypress, against the demo:

```bash
make e2e-open
```

`CYPRESS_BASE_URL` overrides the Cypress base URL. Headless runs use the Electron browser installed with the Cypress package. Cypress is installed in the frontend build image so Vite can build, and it is not copied into the Nginx runtime image.

GitHub Actions and release screenshots are still ahead.
