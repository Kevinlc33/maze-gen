#!/usr/bin/env python3
"""Run the bounded development-only Package A reference validation."""

import argparse
import json
import subprocess
import sys
from pathlib import Path


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--seed", type=int, default=20261202)
    parser.add_argument("--count", type=int, default=96)
    parser.add_argument("--output")
    args = parser.parse_args()

    root = Path(__file__).resolve().parents[2]
    python_candidates = [
        root / ".venv-math" / "Scripts" / "python.exe",
        root / ".venv-math" / "bin" / "python",
        Path(sys.executable),
    ]
    python = next(
        (candidate for candidate in python_candidates if candidate.exists()),
        Path(sys.executable),
    )

    solver = Path(__file__).with_name("reference_solver.py")
    command = [
        str(python),
        str(solver),
        "--seed",
        str(args.seed),
        "--count",
        str(args.count),
    ]
    completed = subprocess.run(
        command,
        check=True,
        capture_output=True,
        text=True,
    )
    report = json.loads(completed.stdout)
    rendered = json.dumps(report, indent=2)
    if args.output:
        output = Path(args.output)
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(rendered + "\n", encoding="utf-8")
    print(
        "Package A independent reference validation: "
        f"{report['caseCount']} cases, "
        f"{report['elapsedMs']} ms"
    )
    counts = {}
    for item in report["results"]:
        status = item["result"]["status"]
        counts[status] = counts.get(status, 0) + 1
    print("Oracle outcomes: " + ", ".join(
        f"{status}={count}" for status, count in sorted(counts.items())
    ))
    if args.output:
        print(f"Report: {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
