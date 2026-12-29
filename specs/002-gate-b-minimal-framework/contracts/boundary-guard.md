# Static Boundary Guard & Secret Isolation Contract

**Branch**: `002-gate-b-minimal-framework`
**Spec**: [`../spec.md`](../spec.md) | **Data Model**: [`../data-model.md`](../data-model.md) | **CLI Contract**: [`./cli-json-v1.schema.json`](./cli-json-v1.schema.json)
**Governance**: Constitution v1.1.1 Principle VI (NON-NEGOTIABLE), Principle V (compile-time-first), FR-010, FR-011, US4, SC-005.
**Research**: R-04 in [`../research.md`](../research.md).

---

## 1. Direction Rules (Immutable Policy)

| Source | Target | Decision |
| --- | --- | --- |
| `app/` | `server/` | **FORBIDDEN** — direct and transitive; `VELORA_BOUNDARY_VIOLATION`, exit `1` |
| `app/` | `shared/` (contracts, schemas, serializable payloads) | **Allowed** |
| `server/` | `app/` (contracts / serializable types) | **Allowed** — no boundary violation, exit `0` (US4 AC3) |
| `server/` | `server/` | **Allowed** |
| `shared/` | `server/` | **Allowed only when not reachable from `app/`**; if reachable from any `app/` module, the originating `app/` import is flagged |

`BoundaryConfig.forbidden` (`['app/ -> server/']`) and `BoundaryConfig.allowed` (`['server/ -> app/']`) are fixed policy constants; configuration MUST NOT weaken them (Constitution Principle VI / FR-010).

---

## 2. Static Import Graph (AST, No Execution)

The guard builds a directed module graph at `check` / `build` time using the TypeScript `7.1.2` subpath AST API (`typescript/ast`, `typescript/ast/visitor`) or `Bun.Transpiler` (note: TypeScript 7 drops the legacy 5.x default `typescript` compiler entry) — **never executing app code** (Principle V):

- Resolves relative imports (`.ts`, `.tsx`, `.js`, `.jsx`, `/index.*`), tsconfig path aliases, `@doct-velora/*` workspace aliases, and dynamic `import()` string literals with static specifiers.
- Follows **barrel / index re-exports** (`export ... from`) as graph edges.
- Follows **transitive chains through `shared/`** and any non-`server/` helper: `app/ → shared/helper → server/` is flagged with the exact same `VELORA_BOUNDARY_VIOLATION` diagnostic and exit `1` as a direct import (US4 AC2, Edge Cases).
- Attributes each violation to the **originating `app/` import** (`file` = `app/...` module, `line` = 1-based line of the offending import statement), with `importChain` recording the ordered path to `server/` for remediation context.
- Never flags `server/ → app/` contract imports.

```text
app/routes/page.tsx  ──(line 3)──>  shared/helpers/data.ts  ──>  server/services/secret.ts
        │
        └── VELORA_BOUNDARY_VIOLATION { file: "app/routes/page.tsx", line: 3,
                                        importChain: ["app/routes/page.tsx",
                                                      "shared/helpers/data.ts",
                                                      "server/services/secret.ts"],
                                        hint: "..." }
```

---

## 3. Secret Leak Scanner (Static + Bundle + SSR HTML)

Three detection layers, sharing one rule set between `check` and `build`:

| Layer | `source` | Detects |
| --- | --- | --- |
| AST source scan of `app/` | `"ast"` | References to server-only env vars (`VELORA_*`, `SERVER_*`, `DATABASE_*`, config `secretEnvNames`); `process.env.<serverOnly>` access; literal secret values declared in `secretValues` |
| Post-build client bundles | `"bundle"` | Secret values, server-only env names, server-only module markers (`server/services/`, `server/realtime/`), stack-trace frames |
| Captured / live SSR HTML + inline payloads | `"ssr-html"` | Secret values, server-only env names, stack traces, unescaped inline bootstrap leakage |

Generalizes Gate A's sentinel scanner (`spikes/gate-a/scripts/check-boundary.ts`, 6 files / 0 leaks on Bun `1.5.0`, `docs/research/gate-a/evidence.md` §2) from regex-only artifact checks to AST-backed source + artifact scanning.

**Reporting hygiene**: `SecretLeakDiagnostic.message` and `hint` MUST name the offending env key or category **without echoing the secret value**; `envName` may carry the key, never the value (no secondary leak through the CLI report).

---

## 4. Diagnostic Shape & `VELORA_*` Codes

`VELORA_BOUNDARY_VIOLATION` (mandatory fields per FR-011):

```json
{
  "code": "VELORA_BOUNDARY_VIOLATION",
  "severity": "error",
  "file": "app/routes/dashboard.tsx",
  "line": 3,
  "message": "Forbidden import from app/ into server/ (direct)",
  "hint": "Move shared contracts or serializable types into shared/ and import from there, or move server-only logic into a loader in server/.",
  "importChain": ["app/routes/dashboard.tsx", "server/services/secret.ts"]
}
```

`VELORA_SECRET_LEAK`:

```json
{
  "code": "VELORA_SECRET_LEAK",
  "severity": "error",
  "file": "dist/client/assets/index-abc123.js",
  "line": null,
  "message": "Server-only env value detected in client bundle",
  "hint": "Remove the server-only env reference from app/ and pass only serializable loader data to the client.",
  "source": "bundle",
  "envName": "VELORA_SERVER_SECRET"
}
```

| Code | Meaning | Severity | Exit |
| --- | --- | --- | --- |
| `VELORA_BOUNDARY_VIOLATION` | Direct or transitive `app/` → `server/` import | `error` | `1` |
| `VELORA_SECRET_LEAK` | Server-only env/secret/stack in `app/` source, client bundle, or SSR HTML | `error` | `1` |

Codes are stable under ADR-09; both records conform to `diagnostic` in [`cli-json-v1.schema.json`](./cli-json-v1.schema.json). Diagnostics are sorted by `(code, file, line)`.

---

## 5. Integration Points & Exit Codes

| Entry point | When guard runs | Failure behavior |
| --- | --- | --- |
| `doct-velora check --json` | On invocation over source tree + available artifacts | Emit schema v1 JSON on `stdout` with `VELORA_BOUNDARY_VIOLATION` / `VELORA_SECRET_LEAK`; `status: "fail"`, `exitCode: 1`; human logs on `stderr` |
| `doct-velora build` (Vite `client` environment) | Before and after client bundle emit | Abort/fail build with exit `1`; 0 secret values in emitted artifacts |
| `doct-velora verify --json` | Combines `check` + `test` + build artifact scan | Same schema v1 JSON contract, exit `1` on any leak |

- **0 leaks** required across `check`, `build`, and client artifacts (SC-005). Any leak is a **failing diagnostic**, never a warning-only pass (FR-011).
- Clean tree with `server/` → `app/` contract imports → `status: "pass"`, `exitCode: 0`, `diagnostics: []` (US4 AC3).
- Invalid guard config / unparseable `tsconfig` → `VELORA_CONFIG_INVALID`, `status: "invalid"`, `exitCode: 2` (schema v1 JSON on `stdout`).

---

## 6. Known Limits (Gate B)

- AST resolution covers static specifiers, tsconfig aliases, `@doct-velora/*` workspace aliases, barrels, and statically analyzable string-literal dynamic imports; fully computed dynamic specifiers (`import(variable)`) cannot be resolved statically and MUST be rejected with `VELORA_BOUNDARY_VIOLATION` (fail-closed) when originating from `app/`.
- Plain-text secret scanning catches values present in built artifacts; it cannot prove absence of secrets derived at runtime. Server-only env is therefore blocked at the AST layer in `app/` as the primary control (defense in depth).
- Gate B operates in a single-process local runtime; multi-process boundary propagation is not part of this contract (ADR-07 / ADR-08 deferred).
