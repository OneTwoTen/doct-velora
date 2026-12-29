# US4 — T12 Fixed-Harness Agent Repair Loop

**Spec**: `specs/003-gate-c-ai-dx-slice/spec.md`

## Architecture & Flow

`runT12Harness` (`examples/gate-c-fixture/harness/t12-loop.ts`) seeds an isolated temporary fixture with a deliberate `app/routes/bad.tsx -> server/secret-store.ts` boundary violation, verifies initial detection (`exitCode: 1`) and context manifest isolation (excluding unrelated `app/routes/clean.tsx`), applies a patch, and independently verifies both boundary scan clearance and zero out-of-whitelist edits.

## Benchmarks

`N/A` — `T12` is a functional correctness and diff-scope acceptance gate, not a throughput/latency benchmark.

## Repro Steps

```bash
PATH="$HOME/.bun/bin:$PATH" bun test examples/gate-c-fixture/tests/t12-loop.test.ts
```

## Evaluation

- Valid whitelisted patch passes (`initialExitCode: 1`, `manifestIsolatedTarget: true`, `finalExitCode: 0`, `unrelatedEdits: []`).
- Out-of-scope edit to `app/routes/clean.tsx` is rejected deterministically.
- Unresolved violation is rejected deterministically (`finalExitCode: 1`).

**Verdict**: **Pass**
