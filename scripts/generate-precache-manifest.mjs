import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const buildDirectory = path.resolve(".next");
const staticDirectory = path.join(buildDirectory, "static");
const publicDirectory = path.resolve("public");
const outputFile = path.join(publicDirectory, "clinic-precache-manifest.js");
const requiredRoutes = [
  "/",
  "/login",
  "/register",
  "/admin",
  "/doctors",
  "/users",
  "/settings",
  "/billing",
  "/subscription-expired",
  "/super-admin",
  "/manifest.webmanifest",
  "/~offline",
];
const assetExtensions = new Set([
  ".avif",
  ".bmp",
  ".css",
  ".eot",
  ".gif",
  ".ico",
  ".jpeg",
  ".jpg",
  ".js",
  ".otf",
  ".png",
  ".svg",
  ".ttf",
  ".webp",
  ".woff",
  ".woff2",
]);
const maxAssetBytes = 5 * 1024 * 1024;

const [buildId, prerenderManifest] = await Promise.all([
  readFile(path.join(buildDirectory, "BUILD_ID"), "utf8"),
  readFile(path.join(buildDirectory, "prerender-manifest.json"), "utf8"),
]);
const prerenderedRoutes = JSON.parse(prerenderManifest).routes;

for (const route of requiredRoutes) {
  if (!Object.hasOwn(prerenderedRoutes, route)) {
    throw new Error(`Required offline route "${route}" is missing from the Next.js build.`);
  }
}

const routes = Object.keys(prerenderedRoutes)
  .filter(
    (route) =>
      route !== "/_not-found" &&
      route !== "/_global-error" &&
      route !== "/favicon.ico",
  )
  .sort();

async function collectFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(fullPath)));
    } else if (assetExtensions.has(path.extname(entry.name).toLowerCase())) {
      files.push(fullPath);
    }
  }

  return files;
}

async function collectPublicAssets(directory) {
  const files = await collectFiles(directory);
  return files.filter(
    (file) =>
      path.resolve(file) !== path.resolve(outputFile) &&
      path.basename(file) !== "sw.js",
  );
}

const nextAssets = await collectFiles(staticDirectory);
const publicAssets = await collectPublicAssets(publicDirectory);
const assetFiles = [...new Set([...nextAssets, ...publicAssets])];
const assets = [];
const skippedAssets = [];

for (const file of assetFiles) {
  const fileStats = await stat(file);
  if (fileStats.size > maxAssetBytes) {
    skippedAssets.push(path.relative(process.cwd(), file));
    continue;
  }

  const root = nextAssets.includes(file) ? staticDirectory : publicDirectory;
  const prefix = root === staticDirectory ? "/_next/static" : "";
  const relativePath = path
    .relative(root, file)
    .split(path.sep)
    .join("/");
  assets.push(`${prefix}/${relativePath}` || "/");
}

assets.sort();
if (!assets.includes("/offline.html")) {
  assets.push("/offline.html");
  assets.sort();
}

const output = [
  `self.__CLINIC_BUILD_ID__ = ${JSON.stringify(buildId.trim())};`,
  `self.__CLINIC_PRECACHE_ROUTES__ = ${JSON.stringify(routes)};`,
  `self.__CLINIC_PRECACHE_ASSETS__ = ${JSON.stringify(assets)};`,
  "",
].join("\n");

await writeFile(outputFile, output, "utf8");
console.log(
  `Generated offline manifest for ${routes.length} routes and ${assets.length} assets.`,
);
if (skippedAssets.length > 0) {
  console.warn(
    `Skipped ${skippedAssets.length} assets larger than ${maxAssetBytes} bytes: ${skippedAssets.join(", ")}`,
  );
}
