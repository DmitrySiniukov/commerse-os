---
name: implement-feature
description: Implements one commerse-os milestone slice with an inspect, plan, implement, test, and review loop. Use when building a milestone, feature, bug fix, or API and UI change in this repository.
---

# Implement a commerse-os slice

Follow the approved plan and `AGENTS.md`. Do not expand product scope.

## Workflow

1. Read the matching plan section, the relevant file in `docs/adr/`, and the scoped rule in `.cursor/rules/`.
2. Inspect the existing module, tests, and `Makefile` before editing.
3. Name the slice, the files you expect to touch, and the command that will prove it.
4. Implement only that slice. Keep routers thin and transaction boundaries in services.
5. Run the narrowest real check. Use `make lint`, `make typecheck`, `make test`, or a single test file. Do not replace a failing test with a weaker one.
6. For a UI change, exercise the affected flow in the browser when the app can run.
7. Ask `backend-reviewer` or `frontend-reviewer` to review the diff when the change touches that domain. They are read-only.
8. Update `docs/implementation-plan.md` only for checks you ran. Leave the rest open.

## Stop conditions

- A required command is missing because an earlier milestone is incomplete. Report that and do the earlier milestone first.
- The change needs a new architectural decision. Stop and ask. Do not add services, brokers, or frameworks the plan excludes.
- Tests fail. Fix the cause or report the failure. Do not claim the slice is done.

## Report

State the slice, the commands and exit codes, the reviewer findings you accepted, and any plan item still unverified.
