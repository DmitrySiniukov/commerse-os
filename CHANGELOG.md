# Changelog

## 0.1.0

Local release candidate for the order and inventory demonstration.

- Compose stack with pinned images, migrations, and an idempotent seed.
- Product, inventory, order, dashboard, and activity APIs.
- Orders commit before a RabbitMQ publish. A separate Celery worker confirms or rejects them.
- Duplicate delivery and a stale SQLAlchemy identity map cannot deduct stock twice.
- Redis dashboard cache with a PostgreSQL fallback.
- React back office with one idempotency key per logical order and bounded polling.
- Pytest, Vitest, and Cypress, including a real broker and worker path.
- GitHub Actions workflow for lint, tests, the production build, and an isolated full stack. The workflow has not run on GitHub yet.

Known limits are listed in the README. There is no authentication and no exactly-once claim.
