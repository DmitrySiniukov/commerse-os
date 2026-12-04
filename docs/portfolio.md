# Portfolio text

Drafts for the owner. They describe the local commerse-os project and do not claim production use.

## GitHub description

Local order and inventory back office with transactional stock, RabbitMQ, and idempotent processing.

## GitHub topics

`fastapi` `postgresql` `rabbitmq` `celery` `redis` `react` `typescript` `cypress` `docker-compose`

## Upwork

**Title:** Order and inventory platform with asynchronous processing

**Role:** Full-stack engineer

**Description:** Designed and built a local B2B order and inventory system. PostgreSQL locks keep multi-product orders all-or-nothing. A separate worker consumes RabbitMQ at least once and will not deduct stock twice. The React back office reuses one idempotency key when a response is lost. Cypress runs against the real API, broker, and worker.

**Skills:** Python, FastAPI, PostgreSQL, RabbitMQ, Celery, Redis, React, TypeScript, Cypress, Docker Compose

**Features to mention:** row locks, commit-before-publish, redispatch, cache-aside Redis, browser idempotency

**Screenshot order:** overview, products, create order, confirmed order, recovery, activity, mobile

## LinkedIn project

Built commerse-os, a local full-stack inventory and order system, to show how a modular monolith can stay correct under retries. PostgreSQL is the source of truth. Orders commit before they are published to RabbitMQ. A Celery worker confirms or rejects the whole order, and a repeated message does not change stock again. Redis caches the dashboard and is allowed to be stale. The browser keeps one idempotency key across an uncertain response. The automated tests include a real broker and a real worker.

## LinkedIn announcement

I finished commerse-os, a portfolio project for transactional inventory and asynchronous orders. It is a local FastAPI and React system with PostgreSQL, RabbitMQ, Celery, and Redis. The part I cared about most was making a retried request and a redelivered message leave stock unchanged. It is a demonstration, not a production deployment.

## Interview notes

- **Why RabbitMQ?** The order is saved first and processed by a separate worker. A durable queue with publisher confirms gives a clear confirmed, failed, or uncertain result. Kafka would have been more machinery than this proof needed.
- **Why is Redis not the source of truth?** The dashboard is a derived cache with a 30-second TTL. Catalog and order writes commit in PostgreSQL and keep working when Redis is down.
- **Why publish after commit?** A message must not exist for an order that rolled back. The remaining risk is a crash after commit and before a confirmed publish. Retry handles that order.
- **Why no outbox?** An outbox would close that crash window. It was excluded so the proof stayed on locks, idempotency, and an explicit retry.
- **How does PostgreSQL prevent overselling?** The worker locks the order, reloads it, then locks products in id order. Deductions and the status change commit together. Stock cannot go negative.
- **Duplicate delivery?** The worker acts only while the order is `PENDING` for that attempt. The lock reloads the row so a stale in-memory object cannot deduct again.
- **Browser idempotency?** One UUID is stored with the payload. A lost response retries that pair. A new UUID requires the user to confirm a new order.
- **Cypress?** The isolated stack runs the API, RabbitMQ, the worker, and Nginx. The browser creates an order and the test reads the resulting stock and movements.
- **Before production?** Authentication, authorization, a real secret store, an outbox or equivalent recovery, network policy beyond localhost, and a hosted CI run on the repository.
