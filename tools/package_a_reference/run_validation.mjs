import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const vitest = spawnSync(
  process.execPath,
  [
    join(root, "node_modules", "vitest", "vitest.mjs"),
    "run",
    "--config",
    join(root, "tools", "package_a_reference", "vitest.config.ts"),
    join(root, "tools", "package_a_reference", "packageADifferential.test.ts"),
    "--reporter=dot",
  ],
  { cwd: root, stdio: "inherit" },
);

if (vitest.error) {
  process.stderr.write(`${vitest.error.message}\n`);
}
process.exitCode = vitest.status ?? 1;
