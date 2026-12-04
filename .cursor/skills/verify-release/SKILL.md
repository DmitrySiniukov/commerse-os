---
name: verify-release
description: Verifies commerse-os runtime behavior, database consistency, RabbitMQ and Celery, Redis caching, the UI, startup, and documentation. Use before marking a milestone or the release done, or when the user asks for smoke or release verification.
---

# Verify commerse-os

Prove behavior. A missing command or a stopped service is an unverified item, not a pass. Use the `verifier` subagent when you want execution kept separate from edits. Do not weaken tests.

## Gates

Run `make check` when the backend and frontend toolchains exist. Until they do, run each existing target and record which prerequisite is missing. `make` exits non-zero when a prerequisite or tool fails.

## Runtime

Use the default Compose project for the demo. `make up` builds and starts it. `make smoke` only probes a stack that is already up. It does not create or delete volumes.

For a destructive or clean-start check, use an isolated project and leave the demo volumes alone:

```bash
COMPOSE_PROJECT_NAME=commerse-os-smoke docker compose up --build -d
COMPOSE_PROJECT_NAME=commerse-os-smoke docker compose down -v
```

`down -v` is allowed only for `commerse-os-smoke`. Never run it against the default project unless the user approves that deletion.

## What to observe

- Startup: `docker compose up --build` migrates and seeds with no hand-written `.env`. `/health/ready` returns 200 when PostgreSQL is up.
- Database: seeded products exist, `LMP-HARBOR-005` has stock 5, and a second startup does not duplicate seed rows or deduct historical stock again.
- Orders: a multi-item order commits as `PENDING`, a separate Celery worker reaches a terminal status, and an insufficient-stock order rejects with stock unchanged.
- Broker: publication returns `confirmed`, `failed`, or `uncertain` within 8 seconds. After RabbitMQ is available, redispatch processes the original pending order. Eager mode does not count as this check.
- Redis: the dashboard summary is cached, and product and order writes still succeed when Redis is unreachable.
- UI: the browser shows live data, pending polling stops on a terminal status or around 60 seconds, and a dispatch error is still visible after reload.
- Cypress: `make e2e-smoke` against the demo, then `make e2e-api` against Compose project `commerse-os-cypress`. Do not run `docker compose down -v` on the demo project. Stopping the Cypress project must omit `-v` unless the user approves deleting those volumes.
- Docs: `README.md` and `docs/architecture.md` match the running system. Do not invent screenshots, metrics, or test results.

## Report

List every command, its exit code, and the plan checklist items it covers. List items that were not run. Do not mark the release done while any mandatory item is unverified.
