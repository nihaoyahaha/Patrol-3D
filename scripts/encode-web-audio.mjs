import { createHash } from "node:crypto";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const assets = fileURLToPath(new URL("../assets/", import.meta.url));
const output = path.join(assets, "web-audio");
const ffmpeg = process.argv[2] ? path.resolve(process.argv[2]) : "ffmpeg";
const tracks = {
  "music/big-rock.mp3": ["128k", "44100"],
  "music/future-gladiator.mp3": ["128k", "44100"],
  "sfx/aircraft-flight-wind.mp3": ["64k", "32000"],
  "sfx/aircraft-takeoff.mp3": ["64k", "24000"],
  "sfx/city-fire-loop.mp3": ["64k", "32000"],
  "sfx/city-traffic.mp3": ["64k", "32000"],
  "sfx/kaiju-dorsal-charge.mp3": ["64k", "32000"],
  "sfx/ocean-ambience.mp3": ["64k", "32000"]
};
const hashes = {};
for (const [track, [bitrate, sampleRate]] of Object.entries(tracks)) {
  const input = path.join(assets, track), target = path.join(output, track);
  await mkdir(path.dirname(target), { recursive: true });
  const original = await readFile(input);
  execFileSync(ffmpeg, [
    "-v", "error", "-nostdin", "-y", "-i", input, "-map", "0:a:0", "-map_metadata", "-1",
    "-b:a", bitrate, "-ar", sampleRate, "-c:a", "libmp3lame", target
  ], { stdio: "inherit", windowsHide: true });
  hashes[track] = {
    original: createHash("sha256").update(original).digest("hex"),
    encoded: createHash("sha256").update(await readFile(target)).digest("hex")
  };
}
await writeFile(path.join(output, "tracks.json"), JSON.stringify(hashes, null, 2) + "\n");
