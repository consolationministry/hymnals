import { cp, copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = path.join(root, "dist");
const packageJson = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
const versionSource = await readFile(path.join(root, "js/version.js"), "utf8");
const workerTemplate = await readFile(path.join(root, "public/service-worker.js"), "utf8");
const appVersion = versionSource.match(/APP_VERSION\s*=\s*"([^"]+)"/)?.[1];
if (appVersion !== packageJson.version) {
  throw new Error(`package.json version (${packageJson.version}) and js/version.js (${appVersion || "missing"}) must match.`);
}

await mkdir(path.join(dist, "assets"), { recursive: true });
await copyFile(path.join(root, "assets/consolation-launcher.png"), path.join(dist, "assets/consolation-launcher.png"));
await copyFile(path.join(root, "assets/consolation-launcher-192.png"), path.join(dist, "assets/consolation-launcher-192.png"));
// Maskable launcher icon. The source PNG is stored as base64 text so it can be
// committed through text-only tooling; the build decodes it back into a real PNG.
await writeFile(
  path.join(dist, "assets/consolation-launcher-maskable.png"),
  Buffer.from((await readFile(path.join(root, "assets/consolation-launcher-maskable.b64"), "utf8")).replace(/\s+/g, ""), "base64")
);
await copyFile(path.join(root, "assets/demo-church-mark.svg"), path.join(dist, "assets/demo-church-mark.svg"));

// GitHub Pages must include the separate static admin app and the source modules it imports.
await cp(path.join(root, "admin"), path.join(dist, "admin"), { recursive: true });
// The live audio WebRTC module loads this AudioWorklet at runtime; publish it beside the module.
await cp(path.join(root, "js/worklets"), path.join(dist, "js/worklets"), { recursive: true });
for (const [directory, filenames] of [
  ["js", ["hymnal-selection.js", "programme-interactions.js", "programme-feed-utils.js", "local-store.js", "cloudinary-live-audio.js", "live-audio-recording.js", "live-audio-realtime.js", "live-audio-webrtc.js"]],
  ["data", ["uploaded-hymns.js", "uploaded-yoruba-hymns.js"]]
]) {
  await mkdir(path.join(dist, directory), { recursive: true });
  await Promise.all(filenames.map(filename =>
    copyFile(path.join(root, directory, filename), path.join(dist, directory, filename))
  ));
}
await copyFile(path.join(root, "manifest.webmanifest"), path.join(dist, "manifest.webmanifest"));
const sourceWorker = await readFile(path.join(root, "service-worker.js"), "utf8");
if (!sourceWorker.includes(`consolation-hymnal-${packageJson.version}`)) {
  throw new Error(`service-worker.js cache version must match package.json (${packageJson.version}).`);
}

async function collectFiles(directory, relative = "") {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const childRelative = path.posix.join(relative, entry.name);
    if (entry.isDirectory()) {
      files.push(...await collectFiles(path.join(directory, entry.name), childRelative));
    } else if (entry.name !== "service-worker.js" && !entry.name.endsWith(".map")) {
      files.push("./" + childRelative);
    }
  }
  return files;
}

const precacheUrls = await collectFiles(dist);
const worker = workerTemplate
  .replace("__CACHE_NAME__", `consolation-hymnal-${packageJson.version}`)
  .replace("__PRECACHE_URLS__", JSON.stringify(precacheUrls));
await writeFile(path.join(dist, "service-worker.js"), worker);

console.log(`Prepared ${precacheUrls.length} offline app files for version ${packageJson.version}.`);
