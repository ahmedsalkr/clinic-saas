import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outputPath = resolve(projectRoot, "lib", "build-number.ts");

let buildNumber;

try {
  const commitCount = execFileSync("git", ["rev-list", "--count", "HEAD"], {
    cwd: projectRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

  if (!/^\d+$/.test(commitCount)) {
    throw new Error("Git returned an invalid commit count.");
  }

  buildNumber = Number(commitCount);
  if (!Number.isSafeInteger(buildNumber)) {
    throw new Error("Git commit count exceeds the safe integer range.");
  }
} catch (error) {
  buildNumber = Date.now();
  console.warn(
    "Could not determine the Git commit count; using a timestamp as the build number.",
    error instanceof Error ? error.message : String(error),
  );
}

writeFileSync(
  outputPath,
  `export const BUILD_NUMBER = ${buildNumber};\n`,
  "utf8",
);
console.info(`Generated build number ${buildNumber}.`);
