# Package A independent reference validation

This directory contains development-only validation for Package A progression
and portal semantics. It is not imported by browser or worker production code.

Run from the repository root:

```powershell
npm run validate:package-a
```

The command:
- Locates `.venv-math/Scripts/python.exe` on Windows or `.venv-math/bin/python`
  on POSIX, falling back to `PYTHON` or the system interpreter.
- Runs the Vitest production/oracle differential suite, which invokes the
  independent NetworkX oracle once for the 12 explicit cases and once for the
  96-case generated corpus.
- Returns nonzero if any fixture or outcome discrepancy remains.

The aggregate runner does not invoke the generated 96-case oracle a second
time before Vitest. The separately documented `run_validation.py` command is
for producing an oracle-only JSON report, not an additional aggregate check.

It evaluates 12 explicit physical cases and 96 deterministic generated cases
with seed `20261202`. Generated fixtures use at most 8 locations, 4 objectives,
and no typed generated portal; explicit fixtures cover portal types and
counterfactual distances. Passing finite tests does not constitute universal proof.

For a JSON report:

```powershell
.venv-math\Scripts\python.exe tools\package_a_reference\run_validation.py --seed 20261202 --count 96 --output .\package-a-reference.json
```

The report is finite computational evidence for the tested domain only. It does
not constitute a universal proof. Invalid authored configuration, conclusive
unsolvability, and incomplete verification remain distinct outcomes.
