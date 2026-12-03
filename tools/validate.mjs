import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const mode = process.argv[2];
const vitestCli = join(root, "node_modules", "vitest", "vitest.mjs");
const vitestVersion = JSON.parse(
  readFileSync(join(root, "node_modules", "vitest", "package.json"), "utf8"),
).version;
const startupAllowanceMs = 10_000;
const nativeCacheDirectory = join(
  root,
  "node_modules",
  ".vite",
  "vitest",
  createHash("sha1").update("").digest("hex"),
);
const nativeResultsPath = join(nativeCacheDirectory, "results.json");
const nativeDependenciesPath = join(nativeCacheDirectory, "dependencies.json");
const incrementalStatePath = join(
  nativeCacheDirectory,
  "maze-incremental-state.json",
);

const testCategories = {
  unit: {
    targetMs: 100,
    testTimeoutMs: 1_000,
    fileProcessTimeoutMs: 180_000,
  },
  component: {
    targetMs: 1_000,
    testTimeoutMs: 10_000,
    fileProcessTimeoutMs: 180_000,
  },
  orchestration: {
    targetMs: 1_000,
    testTimeoutMs: 10_000,
    fileProcessTimeoutMs: 180_000,
  },
  integration: {
    targetMs: 5_000,
    testTimeoutMs: 20_000,
    fileProcessTimeoutMs: 180_000,
  },
  production: {
    targetMs: 20_000,
    testTimeoutMs: 60_000,
    fileProcessTimeoutMs: 180_000,
  },
};

const incrementalModes = {
  "test-incremental": ["run", "--since-last-run", "--reporter=dot"],
  "test-changed": ["run", "--changed", "--reporter=dot"],
  "test-failed": ["run", "--last-failed", "--reporter=dot"],
  "test-related": ["related", "--run", "--reporter=dot"],
};

const cacheSensitivePath = [
  /^(?:package(?:-lock)?\.json|vitest\.config\.ts|vite\.config\.ts|tsconfig(?:\.[^/]+)?\.json)$/i,
  /^src\/test\//i,
  /^src\/core\/algorithmVersions\.ts$/i,
  /^src\/core\/.*worker.*$/i,
  /^src\/core\/workers\//i,
  /^tools\/validate\.mjs$/i,
  /^tools\/package_a_reference\//i,
  /\.py$/i,
  /(^|\/)(__fixtures__|fixtures)(\/|$)/i,
  /\.fixture\.[^/]+$/i,
  /\.snap$/i,
  /(^|\/)[^/]*\.(?:mock|mocks)\.[cm]?[jt]sx?$/i,
];

function currentGitHead() {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

function currentCacheInputs() {
  const files = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    },
  )
    .split("\0")
    .filter((path) => path && cacheSensitivePath.some((pattern) => pattern.test(path)))
    .sort();
  const sensitiveFiles = files.map((path) => {
    const absolutePath = join(root, path);
    const fingerprint = existsSync(absolutePath)
      ? createHash("sha256").update(readFileSync(absolutePath)).digest("hex")
      : "deleted";
    return [path, fingerprint];
  });
  const lockPath = join(root, "package-lock.json");
  return {
    root,
    gitHead: currentGitHead(),
    vitestVersion,
    packageLock: existsSync(lockPath)
      ? createHash("sha256").update(readFileSync(lockPath)).digest("hex")
      : null,
    sensitiveFiles,
  };
}

function nativeCacheStatusError() {
  if (
    !existsSync(incrementalStatePath) ||
    !existsSync(nativeResultsPath) ||
    !existsSync(nativeDependenciesPath)
  ) {
    return "Native Vitest dependency/failure records are cold or incomplete. Run `npm run test:full` or `npm run test` once to initialize them; no full-suite fallback was started.";
  }
  try {
    const state = JSON.parse(readFileSync(incrementalStatePath, "utf8"));
    JSON.parse(readFileSync(nativeResultsPath, "utf8"));
    JSON.parse(readFileSync(nativeDependenciesPath, "utf8"));
    if (state.schemaVersion !== 1) {
      return "Incremental cache metadata is unsupported. Run `npm run test:cache:reset`, then manually initialize with `npm run test:full` or `npm run test`.";
    }
    const current = currentCacheInputs();
    if (state.root !== current.root) {
      return "Incremental cache belongs to another workspace path. Run full validation manually before incremental execution.";
    }
    if (state.gitHead !== current.gitHead) {
      return "Git HEAD changed since the dependency records were initialized. Run full validation manually before incremental execution.";
    }
    if (
      state.vitestVersion !== current.vitestVersion ||
      state.packageLock !== current.packageLock
    ) {
      return "Vitest or dependency manifests changed since cache initialization. Run full validation manually before incremental execution.";
    }
    if (
      JSON.stringify(state.sensitiveFiles) !==
      JSON.stringify(current.sensitiveFiles)
    ) {
      return "A shared test boundary changed (worker, setup/config, algorithm version, filesystem fixture, Python oracle, or external dependency boundary). Run full validation manually before incremental execution.";
    }
    return null;
  } catch {
    return "Native Vitest cache records are invalid. Run `npm run test:cache:reset`, then manually initialize with `npm run test:full` or `npm run test`.";
  }
}

function saveNativeCacheState() {
  if (!existsSync(nativeResultsPath) || !existsSync(nativeDependenciesPath)) {
    process.stderr.write(
      "Native Vitest dependency records were not produced; incremental execution remains blocked until a complete manual initialization.\n",
    );
    return false;
  }
  try {
    JSON.parse(readFileSync(nativeResultsPath, "utf8"));
    JSON.parse(readFileSync(nativeDependenciesPath, "utf8"));
    mkdirSync(nativeCacheDirectory, { recursive: true });
    writeFileSync(
      incrementalStatePath,
      `${JSON.stringify(
        { schemaVersion: 1, ...currentCacheInputs() },
        null,
        2,
      )}\n`,
    );
    return true;
  } catch (error) {
    process.stderr.write(
      `Could not persist incremental cache state: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    return false;
  }
}

function invalidateNativeCacheState() {
  try {
    unlinkSync(incrementalStatePath);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

const quickChecks = [
  {
    name: "production build",
    command: "npm",
    args: ["run", "build"],
    timeoutMs: 120_000,
  },
  { name: "lint", command: "npm", args: ["run", "lint"], timeoutMs: 120_000 },
  {
    name: "formatting check",
    command: "npm",
    args: ["run", "format:check"],
    timeoutMs: 120_000,
  },
  {
    name: "strict OpenSpec validation",
    command: "openspec",
    args: ["validate", "--all", "--strict"],
    timeoutMs: 120_000,
  },
  {
    name: "Git diff check",
    command: "git",
    args: ["diff", "--check", "HEAD"],
    timeoutMs: 120_000,
  },
];

const fullChecks = [
  {
    name: "full behavioral and coverage suite",
    command: "npm",
    args: ["run", "test"],
    timeoutMs: 600_000,
  },
  {
    name: "Package A differential validation",
    command: "npm",
    args: ["run", "validate:package-a"],
    timeoutMs: 300_000,
  },
];

const releaseChecks = [
  {
    name: "Chrome browser acceptance",
    command: "npm",
    args: ["run", "test:e2e"],
    timeoutMs: 600_000,
  },
];

const plans = {
  quick: quickChecks,
  full: [...quickChecks, ...fullChecks],
  release: [...quickChecks, ...fullChecks, ...releaseChecks],
  test: [],
  "test-full": [],
  "test-coverage": [],
  "test-incremental": [],
  "test-changed": [],
  "test-failed": [],
  "test-related": [],
  "test-cache-reset": [],
};

if (mode === "test") {
  const [category, testFile, ...testArgs] = process.argv.slice(3);
  const bounds = testCategories[category];
  if (!bounds || !testFile) {
    process.stderr.write(
      "Usage: node tools/validate.mjs test <unit|component|orchestration|integration|production> <test-file>\n",
    );
    process.exitCode = 2;
  } else {
    const isolatedByName = testArgs.some(
      (argument) =>
        argument === "-t" ||
        argument === "--testNamePattern" ||
        argument.startsWith("--testNamePattern="),
    );
    const processTimeoutMs = isolatedByName
      ? bounds.testTimeoutMs + startupAllowanceMs
      : bounds.fileProcessTimeoutMs;
    plans.test = [
      {
        name: `${category} tests: ${testFile}`,
        command: process.execPath,
        args: [
          vitestCli,
          "run",
          testFile,
          "--reporter=dot",
          `--slowTestThreshold=${bounds.targetMs}`,
          `--testTimeout=${bounds.testTimeoutMs}`,
          ...testArgs,
        ],
        timeoutMs: processTimeoutMs,
        testTimeoutMs: bounds.testTimeoutMs,
        processBudgetIncludesStartup: isolatedByName,
        direct: true,
      },
    ];
  }
}

if (mode === "test-full" || mode === "test-coverage") {
  plans[mode] = [
    {
      name:
        mode === "test-full"
          ? "full behavioral suite"
          : "authoritative coverage suite",
      command: process.execPath,
      args: [
        vitestCli,
        "run",
        "--reporter=dot",
        ...(mode === "test-coverage"
          ? [
              "--coverage.enabled",
              "--coverage.thresholds.100",
              "--coverage.thresholds.perFile",
            ]
          : []),
      ],
      timeoutMs: 600_000,
      direct: true,
      initializesCache: true,
    },
  ];
} else if (Object.hasOwn(incrementalModes, mode)) {
  const modeArgs = process.argv.slice(3).filter((argument) => argument !== "--");
  if (mode === "test-related" && modeArgs.length === 0) {
    process.stderr.write(
      "Usage: npm run test:related -- <source-file> [...source-files]\n",
    );
    process.exitCode = 2;
  } else {
    const cacheError = nativeCacheStatusError();
    if (cacheError) {
      process.stderr.write(`[BLOCKED] ${cacheError}\n`);
      process.exitCode = 2;
    } else {
      plans[mode] = [
        {
          name: `Vitest native ${mode.slice("test-".length)} selection`,
          command: process.execPath,
          args: [
            vitestCli,
            ...incrementalModes[mode],
            ...modeArgs,
          ],
          timeoutMs: 120_000,
          direct: true,
        },
      ];
    }
  }
} else if (mode === "test-cache-reset") {
  plans[mode] = [
    {
      name: "clear Vitest caches",
      command: process.execPath,
      args: [vitestCli, "--clearCache"],
      timeoutMs: 120_000,
      direct: true,
      resetsCache: true,
    },
  ];
}

if (!Object.hasOwn(plans, mode)) {
  process.stderr.write(
    "Usage: node tools/validate.mjs <quick|full|release|test|test-full|test-coverage|test-incremental|test-changed|test-failed|test-related|test-cache-reset>\n",
  );
  process.exitCode = 2;
} else if (process.exitCode === 2) {
  process.exitCode = 2;
} else {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const logDirectory = join(
    root,
    "validation-logs",
    `${timestamp}-${mode}-${process.pid}`,
  );
  mkdirSync(logDirectory, { recursive: true });

  function runCheck(check, index) {
    const logPath = join(
      logDirectory,
      `${String(index + 1).padStart(2, "0")}-${check.name
        .replace(/[^a-z0-9]+/gi, "-")
        .replace(/^-|-$/g, "")
        .toLowerCase()}.log`,
    );
    const log = createWriteStream(logPath, { flags: "wx" });
    const commandLine = `${check.command} ${check.args.join(" ")}`;
    const started = performance.now();
    process.stdout.write(`\n== ${check.name} ==\n$ ${commandLine}\n`);
    if (check.testTimeoutMs) {
      process.stdout.write(
        `[BUDGET] ${check.testTimeoutMs} ms per test; ${check.timeoutMs} ms for this isolated process${check.processBudgetIncludesStartup ? `, including ${startupAllowanceMs} ms startup allowance` : " (multi-test-file watchdog)"}.\n`,
      );
    }
    const windowsCommand = process.platform === "win32";
    const child = spawn(
      check.direct
        ? check.command
        : windowsCommand
          ? process.env.ComSpec || "cmd.exe"
          : check.command,
      check.direct
        ? check.args
        : windowsCommand
          ? ["/d", "/s", "/c", commandLine]
          : check.args,
      {
        cwd: root,
        shell: false,
        windowsHide: true,
        detached: process.platform !== "win32",
      },
    );

    return new Promise((resolve) => {
      let completed = false;
      let timedOut = false;
      let cleanupComplete = true;
      let cleanupError;
      let closeResult;
      let timeout;
      const finish = (exitCode, error) => {
        if (completed) return;
        completed = true;
        clearTimeout(timeout);
        const durationMs = Math.round(performance.now() - started);
        const result = {
          name: check.name,
          command: commandLine,
          exitCode,
          durationMs,
          status: exitCode === 0 ? "pass" : "fail",
          ...(error ? { error } : {}),
          log: logPath,
        };
        log.write(
          `\n[${result.status.toUpperCase()}] exit=${exitCode} duration=${durationMs}ms${error ? ` error=${error}` : ""}\n`,
        );
        log.end(() => {
          process.stdout.write(
            `[${result.status.toUpperCase()}] ${check.name}: exit=${exitCode}, ${durationMs} ms${error ? ` (${error})` : ""}\n`,
          );
          resolve(result);
        });
      };
      const finishAfterClose = () => {
        if (!closeResult || !cleanupComplete) return;
        finish(
          timedOut ? 124 : (closeResult.code ?? 1),
          timedOut
            ? `watchdog exceeded ${check.timeoutMs} ms${cleanupError ? `; process-tree cleanup failed: ${cleanupError}` : ""}`
            : closeResult.signal
              ? `terminated by ${closeResult.signal}`
              : undefined,
        );
      };

      child.stdout?.on("data", (chunk) => {
        log.write(chunk);
        process.stdout.write(chunk);
      });
      child.stderr?.on("data", (chunk) => {
        log.write(chunk);
        process.stderr.write(chunk);
      });
      child.on("error", (error) => finish(1, error.message));
      child.on("close", (code, signal) => {
        closeResult = { code, signal };
        finishAfterClose();
      });
      timeout = setTimeout(() => {
        timedOut = true;
        cleanupComplete = false;
        process.stdout.write(
          `[WATCHDOG] ${check.name} exceeded ${check.timeoutMs} ms; terminating its process tree.\n`,
        );
        const cleanup = terminateProcessTree(child.pid);
        cleanup
          .then((error) => {
            cleanupError = error;
            cleanupComplete = true;
            if (error && child.exitCode === null && !child.killed) {
              child.kill();
            }
            finishAfterClose();
          })
          .catch((error) => {
            cleanupError =
              error instanceof Error ? error.message : String(error);
            cleanupComplete = true;
            if (child.exitCode === null && !child.killed) child.kill();
            finishAfterClose();
          });
      }, check.timeoutMs);
    });
  }

  const results = [];
  for (const [index, check] of plans[mode].entries()) {
    const result = await runCheck(check, index);
    results.push(result);
    if (check.initializesCache && !result.error?.startsWith("watchdog")) {
      saveNativeCacheState();
    }
    if (check.resetsCache) invalidateNativeCacheState();
    if (
      result.error?.startsWith("watchdog") &&
      (mode === "test" ||
        mode === "test-full" ||
        mode === "test-coverage" ||
        Object.hasOwn(incrementalModes, mode))
    ) {
      invalidateNativeCacheState();
      process.stderr.write(
        "Vitest process watchdog expired; incremental metadata was invalidated because native records may be incomplete.\n",
      );
    }
  }

  const summary = {
    mode,
    createdAt: new Date().toISOString(),
    passed: results.filter(({ status }) => status === "pass").length,
    failed: results.filter(({ status }) => status === "fail").length,
    checks: results,
  };
  const summaryPath = join(logDirectory, "summary.json");
  writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`);
  process.stdout.write(
    `\nValidation ${mode}: ${summary.passed} passed, ${summary.failed} failed.\nDetailed logs: ${logDirectory}\n`,
  );
  if (summary.failed > 0) process.exitCode = 1;
}

function terminateProcessTree(pid) {
  if (!pid) return Promise.resolve("child process did not expose a PID");
  if (process.platform !== "win32") {
    try {
      process.kill(-pid, "SIGTERM");
      return new Promise((resolve) => {
        setTimeout(() => {
          try {
            process.kill(-pid, "SIGKILL");
            resolve(undefined);
          } catch (error) {
            if (error.code === "ESRCH") resolve(undefined);
            else resolve(error.message);
          }
        }, 1_000);
      });
    } catch (error) {
      return Promise.resolve(error.code === "ESRCH" ? undefined : error.message);
    }
  }

  const script = [
    `$root=${pid}`,
    "$all=Get-CimInstance Win32_Process",
    "$ids=New-Object 'System.Collections.Generic.List[int]'",
    "$ids.Add($root)",
    "for($i=0;$i -lt $ids.Count;$i++){foreach($p in $all){if([int]$p.ParentProcessId -eq $ids[$i] -and -not $ids.Contains([int]$p.ProcessId)){$ids.Add([int]$p.ProcessId)}}}",
    "for($i=$ids.Count-1;$i -ge 0;$i--){Stop-Process -Id $ids[$i] -Force -ErrorAction SilentlyContinue}",
  ].join("; ");
  const killer = spawn(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", script],
    { windowsHide: true, stdio: "ignore" },
  );
  return new Promise((resolve) => {
    let completed = false;
    const finish = (error) => {
      if (completed) return;
      completed = true;
      clearTimeout(cleanupTimeout);
      resolve(error);
    };
    const cleanupTimeout = setTimeout(() => {
      if (killer.exitCode === null && !killer.killed) killer.kill();
      finish("PowerShell process-tree cleanup exceeded 5000 ms");
    }, 5_000);
    killer.on("error", (error) => finish(error.message));
    killer.on("close", (code) =>
      finish(code === 0 ? undefined : `PowerShell exited with ${code}`),
    );
  });
}
