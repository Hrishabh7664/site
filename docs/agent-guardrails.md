# Agent guardrail operator guide

## Rules

Add destructive command prefixes to `.codex/rules/guardrails.rules` using Starlark `prefix_rule`. Include `justification`, `match`, and `not_match` examples. Check expected commands with `codex execpolicy check --pretty --rules .codex/rules/guardrails.rules -- <command>`.

## ADRs and plans

Add an ADR using the format in `docs/adr/README.md`; verify its claims against current code. Update `PLANS.md` only when phase scope or acceptance gates change. Link decisions instead of duplicating them.

## Checks

Run `rulesmd-lint check --root . --max-tokens 2000 --max-lines 250 --strict`, the three package builds, and `node scripts/check-dependency-direction.mjs`. Package manifests currently define no lint or test scripts.
