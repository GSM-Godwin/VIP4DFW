// Compiles the timezone module and its tests with the project's TypeScript,
// then runs them under several non-Central process timezones so they cannot
// pass just because the machine happens to be in Dallas time.
// Usage: npm test
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const PROCESS_TIMEZONES = ["UTC", "Africa/Lagos"]

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc")
const outDir = mkdtempSync(join(tmpdir(), "vip4dfw-tz-tests-"))

let failed = false
try {
  const build = spawnSync(
    process.execPath,
    [
      tsc,
      "--outDir", outDir,
      "--rootDir", root,
      "--module", "node16",
      "--moduleResolution", "node16",
      "--target", "es2020",
      "--strict",
      "--esModuleInterop",
      "--skipLibCheck",
      join(root, "lib", "timezone.ts"),
      join(root, "tests", "timezone.test.ts"),
    ],
    { stdio: "inherit" },
  )
  if (build.status !== 0) {
    failed = true
  } else {
    for (const tz of PROCESS_TIMEZONES) {
      console.log(`\n=== TZ=${tz} ===`)
      const run = spawnSync(process.execPath, ["--test", join(outDir, "tests", "timezone.test.js")], {
        stdio: "inherit",
        // The compiled files live outside the repo, so point them at its node_modules.
        env: { ...process.env, TZ: tz, NODE_PATH: join(root, "node_modules") },
      })
      if (run.status !== 0) failed = true
    }
  }
} finally {
  rmSync(outDir, { recursive: true, force: true })
}

process.exit(failed ? 1 : 0)
