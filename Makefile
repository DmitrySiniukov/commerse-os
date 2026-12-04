# commerse-os developer gates.
#
# Targets fail closed until the milestone that adds each tool:
#   milestone 1: compose.yaml, backend/pyproject.toml, uv, ruff
#   milestone 2+: pytest against PostgreSQL
#   milestone 4: frontend/package.json scripts lint, typecheck, test, build
#   milestone 5: CI calls these same targets
#
# make down never removes volumes. Clean-start volume removal is documented
# in .cursor/skills/verify-release/SKILL.md and is limited to project
# commerse-os-smoke.

COMPOSE ?= docker compose

.PHONY: help up down logs lint lint-backend lint-frontend typecheck test test-backend test-frontend build check smoke e2e e2e-open e2e-smoke e2e-api e2e-ui

CYPRESS_PROJECT ?= commerse-os-cypress
CYPRESS_COMPOSE = COMPOSE_PROJECT_NAME=$(CYPRESS_PROJECT) $(COMPOSE) -f compose.yaml -f compose.cypress.yaml

help:
	@echo "commerse-os gates (fail closed until each tool exists)"
	@echo "  make up              docker compose up --build"
	@echo "  make down            stop the demo; does not remove volumes"
	@echo "  make logs            follow Compose logs"
	@echo "  make lint            ruff and eslint"
	@echo "  make typecheck       frontend tsc --noEmit"
	@echo "  make test            pytest and vitest"
	@echo "  make build           frontend production build"
	@echo "  make check           lint, typecheck, test, build, compose config"
	@echo "  make smoke           probe the running demo; does not start or delete it"
	@echo "  make e2e-open        open Cypress against the demo; read-only use"
	@echo "  make e2e-smoke       headless Cypress smoke against the running demo"
	@echo "  make e2e-api         headless Cypress API tests on project $(CYPRESS_PROJECT)"
	@echo "  make e2e-ui          headless Cypress browser tests on project $(CYPRESS_PROJECT)"
	@echo "  make e2e             isolated API tests, then isolated browser tests"

up:
	@test -f compose.yaml || { echo "error: compose.yaml is missing (milestone 1)."; exit 1; }
	$(COMPOSE) up --build

down:
	@test -f compose.yaml || { echo "error: compose.yaml is missing (milestone 1)."; exit 1; }
	$(COMPOSE) down

logs:
	@test -f compose.yaml || { echo "error: compose.yaml is missing (milestone 1)."; exit 1; }
	$(COMPOSE) logs -f

lint: lint-backend lint-frontend

lint-backend:
	@test -f backend/pyproject.toml || { echo "error: backend/pyproject.toml is missing (milestone 1)."; exit 1; }
	cd backend && uv run ruff check .

lint-frontend:
	@test -f frontend/package.json || { echo "error: frontend/package.json is missing (milestone 4)."; exit 1; }
	npm --prefix frontend run lint

typecheck:
	@test -f frontend/package.json || { echo "error: frontend/package.json is missing (milestone 4)."; exit 1; }
	npm --prefix frontend run typecheck

test: test-backend test-frontend

test-backend:
	@test -f backend/pyproject.toml || { echo "error: backend/pyproject.toml is missing (milestone 1)."; exit 1; }
	@test -f compose.yaml || { echo "error: compose.yaml is missing (milestone 1)."; exit 1; }
	@$(COMPOSE) exec -T postgres psql -U commerse -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = 'commerse_test'" | grep -q 1 || \
		$(COMPOSE) exec -T postgres psql -U commerse -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE commerse_test"
	$(COMPOSE) run --rm --no-deps --entrypoint uv \
		-e DATABASE_URL=postgresql+psycopg://commerse:commerse-demo@postgres:5432/commerse_test \
		-e CELERY_BROKER_URL=amqp://commerse:commerse-demo@127.0.0.1:1// \
		-v "$(CURDIR)/backend/app:/app/app" \
		-v "$(CURDIR)/backend/tests:/app/tests" \
		-v "$(CURDIR)/backend/alembic:/app/alembic" \
		api run --group dev pytest

test-frontend:
	@test -f frontend/package.json || { echo "error: frontend/package.json is missing (milestone 4)."; exit 1; }
	npm --prefix frontend test

build:
	@test -f frontend/package.json || { echo "error: frontend/package.json is missing (milestone 4)."; exit 1; }
	npm --prefix frontend run build

check: lint typecheck test build
	@test -f compose.yaml || { echo "error: compose.yaml is missing (milestone 1)."; exit 1; }
	$(COMPOSE) config --quiet

smoke:
	@test -f compose.yaml || { echo "error: compose.yaml is missing (milestone 1). Smoke does not start or delete containers."; exit 1; }
	curl -fsS --max-time 5 http://127.0.0.1:8000/health/ready
	curl -fsS --max-time 5 -o /dev/null http://127.0.0.1:3000/

e2e-open:
	npm --prefix frontend run cy:open

e2e: e2e-api e2e-ui

e2e-smoke:
	curl -fsS --max-time 5 http://127.0.0.1:8000/health/ready >/dev/null
	curl -fsS --max-time 5 -o /dev/null http://127.0.0.1:3000/
	npm --prefix frontend run cy:smoke

e2e-api:
	$(CYPRESS_COMPOSE) up --build -d
	@i=0; until curl -fsS http://127.0.0.1:8100/health/ready >/dev/null; do \
		i=$$((i+1)); \
		if [ $$i -gt 60 ]; then echo "isolated API did not become ready"; exit 1; fi; \
		sleep 2; \
	done
	@i=0; until curl -fsS -o /dev/null http://127.0.0.1:3100/; do \
		i=$$((i+1)); \
		if [ $$i -gt 30 ]; then echo "isolated frontend did not become ready"; exit 1; fi; \
		sleep 2; \
	done
	CYPRESS_BASE_URL=http://127.0.0.1:3100 npm --prefix frontend run cy:api

e2e-ui:
	$(CYPRESS_COMPOSE) up --build -d
	@i=0; until curl -fsS http://127.0.0.1:8100/health/ready >/dev/null; do \
		i=$$((i+1)); \
		if [ $$i -gt 60 ]; then echo "isolated API did not become ready"; exit 1; fi; \
		sleep 2; \
	done
	@i=0; until curl -fsS -o /dev/null http://127.0.0.1:3100/; do \
		i=$$((i+1)); \
		if [ $$i -gt 30 ]; then echo "isolated frontend did not become ready"; exit 1; fi; \
		sleep 2; \
	done
	CYPRESS_BASE_URL=http://127.0.0.1:3100 npm --prefix frontend run cy:ui
