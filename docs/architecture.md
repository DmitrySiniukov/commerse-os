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

  UI->>API: POST /orders
  API->>DB: Save PENDING order and items
  API->>DB: Commit
  API->>MQ: Publish process_order
  MQ-->>API: Publisher confirm
  API-->>UI: 202 dispatch confirmed
  MQ->>Worker: Deliver task
  Worker->>DB: Lock order and products
  Worker->>DB: Deduct stock and set CONFIRMED
  Worker->>DB: Commit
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

RabbitMQ delivery is at-least-once. The worker locks the order row and continues only while the order is `PENDING` for the message's `dispatch_attempt`. A second delivery sees a terminal status or a newer attempt and does not deduct stock again.

## Publication failure

The order transaction commits before publication. If the broker is down, the order stays `PENDING`, the response says `failed` or `uncertain`, and an order event records that outcome. `POST /orders/{id}/retry` advances the attempt and publishes again. There is no transactional outbox. A crash after commit and before a confirmed publish can leave a pending order with no message until someone retries it.
