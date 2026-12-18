import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile, rename } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const project = fileURLToPath(new URL("../", import.meta.url));
const output = path.resolve(project, process.argv[2] ?? "dist-web");
const posix = path.posix;
const source = file => readFile(path.join(project, file));
const built = new Map();
const dependencies = new Set();
const mime = {
  ".glb": "model/gltf-binary",
  ".json": "application/json",
  ".png": "image/png",
  ".webp": "image/webp",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav"
};

async function writeImmutable(file, bytes) {
  try {
    await writeFile(file, bytes, { flag: "wx" });
    return true;
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    if (!bytes.equals(await readFile(file))) {
      throw new Error("Published file does not match its content hash: " + file);
    }
    return false;
  }
}

async function emit(file, bytes) {
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 20);
  const ext = posix.extname(file);
  const name = "static/" + file.slice(0, -ext.length) + "." + hash + ext;
  const dest = path.join(output, name);
  await mkdir(path.dirname(dest), { recursive: true });
  await writeImmutable(dest, bytes);
  let wireBytes = bytes.length;
  if (bytes.length > 1024 && [".js", ".css", ".json", ".glb", ".wav"].includes(ext)) {
    // Store a compressed representation once on the build machine. Caddy
    // can serve either representation without compressing files per request.
    let compressed;
    try {
      compressed = await readFile(dest + ".gz");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      compressed = gzipSync(bytes, { level: 6 });
      if (compressed.length < bytes.length * .95) {
        await writeImmutable(dest + ".gz", compressed);
      }
    }
    if (compressed.length < bytes.length * .95) wireBytes = compressed.length;
  }
  return { url: "./" + name, bytes: bytes.length, wireBytes };
}

function resolveModule(from, specifier) {
  if (specifier === "three") return "vendor/three/build/three.module.js";
  if (specifier.startsWith("three/addons/")) return "vendor/" + specifier;
  return posix.normalize(posix.join(posix.dirname(from), specifier));
}

async function buildModule(file) {
  if (built.has(file)) return built.get(file);
  if (dependencies.has(file)) throw new Error("Circular module reference in web build: " + file);
  dependencies.add(file);
  const body = (await source(file)).toString("utf8");
  // The project uses string-literal imports and a literal Worker URL.
  const imports = /(\bfrom\s*|\bimport\s*(?:\(\s*)?|\bnew URL\(\s*)(["'])((?:\.{1,2}\/|three(?:\/addons\/)?)[^"'\r\n]*?)(\2)/g;
  let generated = "", cursor = 0;
  for (const match of body.matchAll(imports)) {
    const [, prefix, quote, specifier] = match;
    if (specifier !== "three" && !specifier.endsWith(".js")) continue;
    const before = body.slice(body.lastIndexOf("\n", match.index - 1) + 1, match.index).trimStart();
    if (before.startsWith("*") || before.startsWith("//")) continue;
    const target = await buildModule(resolveModule(file, specifier));
    const relative = posix.relative(posix.dirname("static/" + file), target.url.slice(2));
    generated += body.slice(cursor, match.index) + prefix + quote +
      (relative.startsWith(".") ? relative : "./" + relative) + quote;
    cursor = match.index + match[0].length;
  }
  generated += body.slice(cursor);
  const result = await emit(file, Buffer.from(generated));
  built.set(file, result);
  dependencies.delete(file);
  return result;
}

async function publishAssets() {
  const audio = (await source("src/audio.js")).toString("utf8");
  const variants = JSON.parse(await source("assets/web-audio/tracks.json"));
  const sounds = [...audio.matchAll(/assetUrl\("((?:music|sfx)\/[^"]+)"\)/g)].map(match => match[1]);
  sounds.push(...Array.from({length: 10}, (_, i) => "sfx/kaiju-roar-" + String(i + 1).padStart(2, "0") + ".wav"));
  const models = (await readdir(path.join(project, "assets"), { withFileTypes: true }))
    .filter(entry => entry.isFile() && mime[posix.extname(entry.name)])
    .filter(entry => entry.name !== "harbor.glb" && entry.name !== "bay-clouds.png")
    .map(entry => entry.name);
  const files = {};
  for (const file of [...new Set([...models, ...sounds])].sort()) {
    let bytes = await source("assets/" + file);
    const variant = variants[file];
    if (variant && createHash("sha256").update(bytes).digest("hex") === variant.original) {
      const compact = await source("assets/web-audio/" + file);
      if (createHash("sha256").update(compact).digest("hex") !== variant.encoded) {
        throw new Error("Compressed audio does not match its manifest: " + file);
      }
      if (compact.length < bytes.length) bytes = compact;
    }
    // The release loader can feed embedded GLBs through Blob URLs.
    if (file.endsWith(".glb")) {
      const metadata = JSON.parse(bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)));
      for (const { uri } of [...(metadata.buffers ?? []), ...(metadata.images ?? [])]) {
        if (uri && !uri.startsWith("data:")) throw new Error("External resource inside " + file);
      }
    }
    files[file] = { ...await emit("assets/" + file, bytes), type: mime[posix.extname(file)] };
  }
  return files;
}

const stylesheet = await emit("src/style.css", await source("src/style.css"));
const fullscreen = await emit("src/fullscreen.js", await source("src/fullscreen.js"));
const manifest = JSON.parse(await source("assets/patrol.webmanifest"));
// The published manifest lives under static/assets, including on /patrol/ installs.
manifest.start_url = manifest.scope = "../../";
let touchIcon;
for (const icon of manifest.icons) {
  const file = posix.join("assets", icon.src);
  const builtIcon = await emit(file, await source(file));
  icon.src = "./" + posix.relative("static/assets", builtIcon.url.slice(2));
  if (icon.sizes === "192x192") touchIcon = builtIcon.url;
}
// JSON keeps the manifest's media type recognized by existing Caddy configurations.
const mobileApp = await emit("assets/patrol-app.json", Buffer.from(JSON.stringify(manifest)));
const files = await publishAssets();
const entry = await buildModule("src/web-entry.js");
await emit("vendor/three/LICENSE.txt", await source("vendor/three/LICENSE"));
const replaces = [
  ['./src/style.css', stylesheet.url],
  ['./src/fullscreen.js', fullscreen.url],
  ['./assets/patrol.webmanifest', mobileApp.url],
  ['./assets/icons/patrol-192.png', touchIcon],
  ['<script type="importmap">', '<script type="application/json" id="patrol-assets">'],
  ['{"imports":{"three":"./vendor/three/build/three.module.js","three/addons/":"./vendor/three/addons/"}}',
    JSON.stringify(files).replaceAll("<", "\\u003c")],
  ['./assets/title-tokyo-bay.webp', files["title-tokyo-bay.webp"].url],
  ['<script type="module" src="./src/main.js"></script>', '<script type="module" src="' + entry.url + '"></script>'],
  ['<i id="load-fill"></i></div>',
    '<i id="load-fill"></i></div>\n              <button id="retry-download" class="utility" type="button" hidden>重试下载</button>']
];
let html = (await source("index.html")).toString("utf8");
for (const [before, after] of replaces) {
  if (!html.includes(before)) throw new Error("Web build could not patch index.html: " + before);
  html = html.replace(before, () => after);
}
await writeFile(path.join(output, "Caddyfile"), await source("scripts/Caddyfile.web"));
const pending = path.join(output, "index." + process.pid + ".tmp");
await writeFile(pending, html, { flag: "wx" });
// Publish the entry last so it never references files still being written.
await rename(pending, path.join(output, "index.html"));
console.log("Patrol web release: " + output);
