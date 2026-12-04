# commerse-os agent instructions

commerse-os is a local B2B order and inventory proof of concept. The name stays exactly `commerse-os`. It is a modular monolith: a React back office, one FastAPI codebase, a separate Celery worker, PostgreSQL, RabbitMQ, and Redis. `docker compose up --build` is the demo path. Authentication, payments, microservices, a transactional outbox, and WebSockets are out of scope.

## Sources of truth

Read these before changing behavior. Do not restate them into a second specification.

1. The approved plan: `.cursor/plans/commerse_os_poc_5c8df8a7.plan.md`. After implementation starts, maintain the copy at `docs/implementation-plan.md` and treat that copy as the living checklist.
2. Accepted decisions: `docs/adr/`.
3. This file, for agent workflow only.

If a chat, rule, or skill conflicts with the plan or an ADR, the plan and ADRs win. Record a real deviation in the implementation plan. Do not invent a new architecture decision to get past a task.

## Engineering principles

- Build one milestone at a time and keep a working vertical slice: Compose and database, catalog and inventory, asynchronous orders, the React UI, then correctness tests and documentation.
- Put transaction boundaries and business rules in service functions. Keep HTTP handlers thin.
- Prefer a failing check over a prompt that claims the check passed.
- Cut optional UI (theme, extra charts, advanced filters, URL-synced filters, animation) before cutting correctness, startup, or the broker path.
- Do not expand the product. The plan lists what is out of scope.

## Development and verification

1. Inspect the plan section and the ADR that match the change.
2. Inspect the existing code and the current `Makefile` targets.
3. Implement only that slice.
4. Run the narrowest real command (`make lint`, `make test`, or a single pytest/vitest file).
5. For UI changes, exercise the flow in the browser against the API and worker.
6. Update `docs/implementation-plan.md` only for items you actually verified.
7. Use `.cursor/skills/implement-feature/SKILL.md` for feature work and `.cursor/skills/verify-release/SKILL.md` before calling a milestone or the release done.
8. Ask the `backend-reviewer` or `frontend-reviewer` subagent to review domain changes, and the `verifier` subagent to run gates. Reviewers are read-only. The verifier may run tests and builds and must not edit the application or weaken tests.

`make down` stops containers and does not delete volumes. A clean-start check uses Compose project name `commerse-os-smoke` so the demo volumes stay in place. Do not run `docker compose down -v` on the default project unless the user approves it.

## Critical business invariants

- Stock quantity never goes negative. An order is fulfilled completely or not at all. The same order never deducts inventory twice.
- The server computes prices and totals with `Decimal` from current catalog prices and stores those snapshots. The API emits decimal strings. The client total is a preview.
- Persist the `PENDING` order and commit before publishing to RabbitMQ. Do not hold a database transaction open across publication.
- Publish with publisher confirms and an 8-second budget. Responses distinguish `confirmed`, `failed`, and `uncertain`. Duplicate delivery stays safe.
- A worker processes only `PENDING` for the matching `dispatch_attempt`. A stale technical failure must not overwrite `CONFIRMED` or `REJECTED`.
- The same idempotency key and payload return the existing order. The same key with a different payload returns HTTP 409. The browser reuses one key across retries of the same logical order.
- Redis is a 30-second dashboard cache. Cache failures are logged and ignored. Product and order operations keep working when Redis is down. `/health/ready` depends on PostgreSQL.
- Restarting the stack must not insert duplicate seed rows or deduct historical stock again.
- Order status in PostgreSQL is authoritative. Celery has no result backend.

## Backend and frontend standards

Backend: Python 3.13, typed code, Ruff, Pydantic v2, sync SQLAlchemy 2.x, one session per request or task, `pool_pre_ping=True`, and `engine.dispose(close=False)` after a Celery prefork. Whitelist sort fields. Return safe error messages.

Frontend: TypeScript strict, TanStack Query for server state, React state for UI state, React Hook Form and Zod, accessible dialogs and tables, skeletons, empty states, and error states with retry. Do not confirm an order or change displayed stock before the server does. Poll a pending order every 1 second for 15 seconds, then every 3 seconds, and stop automatic polling around 60 seconds or as soon as the status is terminal.

Details live in `.cursor/rules/`.

## Testing requirements

Concurrency and transaction tests use PostgreSQL and separate sessions, not SQLite. At least one integration test or the Docker smoke path must use RabbitMQ and a separate Celery worker, not eager mode.

Pytest owns database behavior. Vitest and Testing Library own component behavior. Cypress owns the running browser and same-origin API. `make e2e-smoke` reads the demo. `make e2e-api` uses Compose project `commerse-os-cypress` and must not truncate or delete the demo volumes.

Required behavior is listed in the plan's test section: catalog validation, server-side totals, idempotent and concurrent creates, all-or-nothing stock, duplicate delivery, stale failure handling, Redis loss, bounded publish failure, and redispatch after the broker returns. The frontend keeps a same-key retry test, status rendering, `tsc --noEmit`, a production build, and Cypress coverage for the behavior that exists.

Do not delete or weaken a test to make a gate pass. Do not mock the behavior a test was added to prove.

## Security constraints

The demo has no authentication and binds published ports to `127.0.0.1`. Demo credentials belong only in Compose defaults and `.env.example`. Do not commit real secrets, and do not treat `.gitignore` or `.cursorignore` as secret storage. Do not put stack traces or broker internals in API responses. The README must say the stack is a local demonstration and must not be exposed to the public internet as-is.

## Git workflow

Commit only when the user asks, or when an approved implementation milestone is complete and the user has asked for milestone commits. One logical local commit per completed milestone. Do not commit `.env` or other secrets. Do not force-push, skip hooks, or push unless the user explicitly asks.

## Definition of done

A slice is done only when its plan exit check was executed and the observed result matches the claim. The release is done only when the plan's definition of done holds: one-command startup, migrated and seeded data, live UI, atomic idempotent processing through a separate worker, Redis used as a real cache, critical tests, a production frontend build, and documentation that matches the running system.

## Completion reporting

Report commands, exit codes, and what was not run. Say when a check could not be run because a tool or service is missing. Do not mark a plan checkbox for an unverified item. Do not describe a target as passing because it has not been implemented yet. `make` gates are fail-closed until the milestone that adds each tool.
