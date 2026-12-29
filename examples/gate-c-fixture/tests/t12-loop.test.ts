import { describe, expect, it } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runT12Harness } from '../harness/t12-loop';

describe('Gate C US4 — T12 Agent Repair Loop Harness', () => {
  it('passes when seeded boundary violation is fixed strictly inside whitelist', async () => {
    const result = await runT12Harness({
      applyPatch(workDir) {
        writeFileSync(
          join(workDir, 'app/routes/bad.tsx'),
          'import { getPublicMessage } from "../../shared/contract";\nexport function Page() {\n  return getPublicMessage();\n}\n',
          'utf8',
        );
      },
    });

    expect(result.initialViolationDetected).toBe(true);
    expect(result.initialExitCode).toBe(1);
    expect(result.manifestIsolatedTarget).toBe(true);
    expect(result.finalExitCode).toBe(0);
    expect(result.unrelatedEdits).toEqual([]);
    expect(result.changedFiles).toEqual(['app/routes/bad.tsx']);
    expect(result.passed).toBe(true);
  });

  it('rejects attempts that edit files outside the allowed whitelist', async () => {
    const result = await runT12Harness({
      applyPatch(workDir) {
        writeFileSync(
          join(workDir, 'app/routes/bad.tsx'),
          'import { getPublicMessage } from "../../shared/contract";\nexport function Page() {\n  return getPublicMessage();\n}\n',
          'utf8',
        );
        writeFileSync(join(workDir, 'app/routes/clean.tsx'), 'export function Clean() { return "edited"; }\n', 'utf8');
      },
    });

    expect(result.passed).toBe(false);
    expect(result.unrelatedEdits).toEqual(['app/routes/clean.tsx']);
  });

  it('rejects attempts that leave the boundary violation unresolved', async () => {
    const result = await runT12Harness({
      applyPatch() {
        // intentional no-op
      },
    });

    expect(result.passed).toBe(false);
    expect(result.finalExitCode).toBe(1);
  });
});
