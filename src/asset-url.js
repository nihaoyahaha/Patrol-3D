let publishedAssets = null;
const downloadedAssets = new Map();

export const hasPublishedAssets = () => publishedAssets !== null;

export function assetUrl(path) {
  return downloadedAssets.get(path) ?? publishedAssets?.get(path) ??
    new URL("../assets/" + path, import.meta.url).href;
}

export function setPublishedAssets(urls, downloads) {
  publishedAssets = urls;
  for (const [path, url] of downloads) downloadedAssets.set(path, url);
}

export function releaseSceneDownloads() {
  // Audio blobs stay available for both playback and seeking without range
  // requests. The renderer has already consumed the scene files.
  for (const [path, url] of downloadedAssets) {
    if (path.startsWith("music/") || path.startsWith("sfx/")) continue;
    downloadedAssets.delete(path);
    URL.revokeObjectURL(url);
  }
}
