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

.PHONY: help up down logs lint lint-backend lint-frontend typecheck test test-backend test-frontend build check smoke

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
	cd backend && uv run pytest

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
