import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

const parseBuildCounter = (value) => {
  const normalized = value?.trim();
  if (!/^\d{1,7}$/.test(normalized ?? "")) return null;

  const number = Number(normalized);
  return Number.isSafeInteger(number) && number > 0
    ? String(number)
    : null;
};

const buildNumberFromCommitSha = (value) => {
  const shortSha = value?.trim().slice(0, 7);
  if (!/^[a-f\d]{7}$/i.test(shortSha ?? "")) return null;

  return String((Number.parseInt(shortSha, 16) % 9_999_999) + 1);
};

let buildNumber = null;
if (process.env.VERCEL === "1") {
  buildNumber =
    parseBuildCounter(process.env.VERCEL_BUILD_NUMBER) ??
    buildNumberFromCommitSha(process.env.VERCEL_GIT_COMMIT_SHA);
}

if (!buildNumber) {
  try {
    buildNumber = parseBuildCounter(
      execFileSync("git", ["rev-list", "--count", "HEAD"], {
        encoding: "utf8",
      }),
    );
  } catch {
    console.warn("Git commit count is unavailable; using a deterministic fallback.");
  }
}

if (!buildNumber) {
  buildNumber =
    parseBuildCounter(process.env.VERCEL_BUILD_NUMBER) ??
    parseBuildCounter(process.env.GITHUB_RUN_NUMBER) ??
    parseBuildCounter(process.env.BUILD_NUMBER) ??
    buildNumberFromCommitSha(process.env.VERCEL_GIT_COMMIT_SHA) ??
    "1";
}

writeFileSync(
  resolve(process.cwd(), "lib", "build-number.ts"),
  `export const BUILD_NUMBER = ${buildNumber};\n`,
  "utf8",
);
console.log(`Generated clinic app build number ${buildNumber}.`);
