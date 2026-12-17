import { setPublishedAssets, releaseSceneDownloads } from "./asset-url.js";

const retry = document.getElementById("retry-download");
const label = document.getElementById("load-label");
const counter = document.getElementById("load-percent");
const progress = document.getElementById("load-progress");
const fill = document.getElementById("load-fill");
const mb = bytes => (bytes / 1_000_000).toFixed(1);

const manifest = JSON.parse(document.getElementById("patrol-assets").textContent);
const urls = new Map(Object.entries(manifest).map(([path, file]) => [
  path, new URL(file.url, document.baseURI).href
]));
const mode = new URLSearchParams(location.search).get("models");
const initialModels = new Set();
if (mode !== "procedural") {
  initialModels.add("fighter.glb").add("giant-dj.glb").add("giant-dj-steps.json");
  initialModels.add(mode === "default" ? "kaiju.glb" :
    mode === "legacy" ? "kaiju-custom.glb" : "godzilla_rigged_animated.glb");
}
const queue = Object.entries(manifest).filter(([path]) =>
  initialModels.has(path) || path.startsWith("music/") || path.startsWith("sfx/"));
const total = queue.reduce((bytes, [, file]) => bytes + file.bytes, 0);

async function preload() {
  const downloads = new Map();
  const controller = new AbortController();
  // Large responses can exceed the browser's ordinary HTTP cache limit.
  // Cache Storage keeps the completed bytes under the same immutable URL.
  const cache = await window.caches?.open("patrol-published-assets-v1").catch(() => null);
  let next = 0, fromCache = 0, fetched = 0, lastPaint = -Infinity;
  let activeDownloads = 0, failedWrites = 0;
  function paint(force = false) {
    const now = performance.now();
    if (!force && now - lastPaint < 80) return;
    lastPaint = now;
    const percent = Math.min(100, Math.floor((fromCache + fetched) * 100 / total));
    fill.style.width = percent + "%";
    counter.textContent = percent + "%";
    progress.setAttribute("aria-valuenow", String(percent));
    if (activeDownloads || fetched) {
      label.textContent = fromCache
        ? `读取缓存 ${mb(fromCache)} MB · 下载 ${mb(fetched)} MB`
        : `下载游戏资源 · ${mb(fetched)} / ${mb(total)} MB`;
    } else {
      label.textContent = `读取本机缓存 · ${mb(fromCache)} / ${mb(total)} MB`;
    }
  }

  async function downloadNext() {
    while (!controller.signal.aborted && next < queue.length) {
      const [path, file] = queue[next++];
      const url = urls.get(path);
      const stored = await cache?.match(url).catch(() => null);
      const cachedBlob = stored && await stored.blob().catch(() => null);
      if (controller.signal.aborted) return;
      if (cachedBlob?.size === file.bytes) {
        downloads.set(path, URL.createObjectURL(cachedBlob));
        fromCache += cachedBlob.size;
        paint();
        continue;
      }
      activeDownloads++;
      paint();
      const response = await fetch(url, { cache: "force-cache", signal: controller.signal });
      if (!response.ok || !response.body) throw new Error(`${path} (${response.status})`);
      const reader = response.body.getReader();
      const chunks = [];
      let size = 0;
      for (;;) {
        const { value, done: finished } = await reader.read();
        if (finished) break;
        chunks.push(value);
        size += value.byteLength;
        fetched += value.byteLength;
        paint();
      }
      if (size !== file.bytes) {
        throw new Error(`${path} 的文件大小与发布清单不符`);
      }
      const blob = new Blob(chunks, { type: file.type });
      downloads.set(path, URL.createObjectURL(blob));
      activeDownloads--;
      await cache?.put(url, new Response(blob, { headers: { "Content-Type": file.type } }))
        .catch(() => { failedWrites++; });
    }
  }

  paint(true);
  const workers = Array.from({ length: 4 }, downloadNext);
  try {
    await Promise.all(workers);
    paint(true);
    if (!cache || failedWrites) {
      console.warn("浏览器未能保存全部游戏资源到本机缓存", { failedWrites });
    }
    return downloads;
  } catch (error) {
    controller.abort();
    await Promise.allSettled(workers);
    for (const url of downloads.values()) URL.revokeObjectURL(url);
    throw error;
  }
}

async function start() {
  retry.hidden = true;
  let downloads;
  try {
    downloads = await preload();
  } catch (error) {
    console.warn("游戏资源下载未完成", error);
    label.textContent = "下载中断，请检查网络后重试";
    retry.textContent = "重试下载";
    retry.hidden = false;
    retry.onclick = start;
    return;
  }
  setPublishedAssets(urls, downloads);
  downloads.clear();
  label.textContent = "资源就绪 · 正在初始化场景";
  try {
    const { boot } = await import("./main.js");
    if (!await boot) throw new Error("场景未能启动");
  } catch (error) {
    console.error(error);
    retry.textContent = "重新加载页面";
    retry.hidden = false;
    retry.onclick = () => location.reload();
  } finally {
    releaseSceneDownloads();
  }
}

void start();
