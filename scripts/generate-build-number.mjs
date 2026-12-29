import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

const isBuildNumber = (value) => /^\d+$/.test(value ?? "");
const configuredBuildNumber = [
  process.env.GITHUB_RUN_NUMBER,
  process.env.BUILD_NUMBER,
].find(isBuildNumber);

let buildNumber = configuredBuildNumber;

if (!buildNumber && process.env.VERCEL === "1") {
  buildNumber = String(Date.now());
}

if (!buildNumber) {
  try {
    buildNumber = execFileSync("git", ["rev-list", "--count", "HEAD"], {
      encoding: "utf8",
    }).trim();
  } catch (error) {
    console.warn(
      "Git commit count is unavailable; using the current build timestamp.",
      error,
    );
    buildNumber = String(Date.now());
  }
}

if (!isBuildNumber(buildNumber)) {
  throw new Error(`Invalid generated build number: ${buildNumber}`);
}

writeFileSync(
  resolve(process.cwd(), ".clinic-build-number"),
  `${buildNumber}\n`,
  "utf8",
);
console.log(`Generated clinic app build number ${buildNumber}.`);
