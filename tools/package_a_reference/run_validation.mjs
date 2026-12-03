import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const pythonCandidates = [
  join(root, ".venv-math", "Scripts", "python.exe"),
  join(root, ".venv-math", "bin", "python"),
  process.env.PYTHON,
].filter((candidate) => typeof candidate === "string");
const python =
  pythonCandidates.find((candidate) => existsSync(candidate)) ??
  (process.platform === "win32" ? "python.exe" : "python3");

const oracle = spawnSync(
  python,
  [
    join(root, "tools", "package_a_reference", "reference_solver.py"),
    "--seed",
    "20261202",
    "--count",
    "96",
  ],
  { cwd: root, encoding: "utf8" },
);
if (oracle.status !== 0) {
  process.stderr.write(oracle.stderr || oracle.stdout);
  process.exit(oracle.status ?? 1);
}
try {
  const report = JSON.parse(oracle.stdout);
  const distribution = {};
  for (const item of report.results) {
    distribution[item.result.status] =
      (distribution[item.result.status] ?? 0) + 1;
  }
  process.stdout.write(
    `Package A oracle: ${report.caseCount} cases, ${report.elapsedMs} ms, NetworkX ${report.networkxVersion}\n`,
  );
  process.stdout.write(
    `Oracle outcomes: ${Object.entries(distribution)
      .map(([status, count]) => `${status}=${count}`)
      .join(", ")}\n`,
  );
} catch {
  process.stdout.write(oracle.stdout);
}

const vitest = spawnSync(
  process.execPath,
  [
    join(root, "node_modules", "vitest", "vitest.mjs"),
    "run",
    join(root, "tools", "package_a_reference", "packageADifferential.test.ts"),
  ],
  { cwd: root, encoding: "utf8", stdio: "inherit" },
);
process.exit(vitest.status ?? 1);
