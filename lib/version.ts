// Update the base version for patch, minor, or major releases.
export const BASE_APP_VERSION = "v1.0.0";

const gitCommitSha = process.env.VERCEL_GIT_COMMIT_SHA?.trim();

export const APP_VERSION = gitCommitSha
  ? `${BASE_APP_VERSION} (${gitCommitSha.slice(0, 7)})`
  : BASE_APP_VERSION;
