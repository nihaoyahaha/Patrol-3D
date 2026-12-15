const { app, BrowserWindow, Menu, dialog, net, protocol, session } = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const scheme = "patrol";
const gameUrl = "patrol://game/index.html";
const gameRoot = path.join(__dirname, "game");

protocol.registerSchemesAsPrivileged([{
  scheme,
  privileges: {
    standard: true,
    secure: true,
    supportFetchAPI: true,
    corsEnabled: true,
    stream: true
  }
}]);

async function loadGameFile(request) {
  const url = new URL(request.url);
  if (url.host !== "game") return new Response(null, { status: 404 });
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405 });
  }

  try {
    const relative = decodeURIComponent(url.pathname.slice(1));
    const filePath = path.resolve(gameRoot, relative);
    const pathFromGame = path.relative(gameRoot, filePath);
    if (!pathFromGame || pathFromGame === ".." || pathFromGame.startsWith(".." + path.sep) ||
        path.isAbsolute(pathFromGame)) {
      return new Response(null, { status: 404 });
    }
    return await net.fetch(pathToFileURL(filePath).href, {
      method: request.method,
      headers: request.headers
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}

async function openGame() {
  protocol.handle(scheme, loadGameFile);
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, reply) => reply(false));
  Menu.setApplicationMenu(null);
  const window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 800,
    minHeight: 520,
    show: false,
    backgroundColor: "#10141d",
    title: "巡航者",
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true
    }
  });

  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", event => event.preventDefault());
  window.once("ready-to-show", () => window.show());
  await window.loadURL(gameUrl);
}

app.whenReady().then(openGame).catch(() => {
  dialog.showErrorBox("巡航者启动失败", "请完整解压游戏文件夹，再打开 Patrol.exe。");
  app.quit();
});
app.on("window-all-closed", () => app.quit());
