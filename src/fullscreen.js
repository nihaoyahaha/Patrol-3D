(() => {
  const root = document.documentElement;
  const shell = document.querySelector(".shell");
  const button = document.getElementById("fullscreen");
  const caption = button.querySelector("span");
  const help = document.getElementById("fullscreen-help");
  const detail = document.getElementById("fullscreen-help-detail");
  const install = document.getElementById("fullscreen-install");
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const mobile = apple || /Android/.test(navigator.userAgent) || matchMedia("(pointer: coarse)").matches;
  const installed = mobile && (navigator.standalone === true ||
    matchMedia("(display-mode: standalone), (display-mode: fullscreen)").matches);
  const nativeActive = () => Boolean(document.fullscreenElement ||
    document.webkitFullscreenElement || document.webkitCurrentFullScreenElement || document.webkitIsFullScreen);
  let immersive = false;
  let pending = null;
  let installPrompt = null;

  function enterImmersive() {
    immersive = true;
    if (!mobile) return;
    detail.textContent = apple
      ? "用 Safari 打开游戏，点「分享」→「添加到主屏幕」。如果出现「打开为网页 App」选项，请开启，再从桌面图标启动。"
      : "用系统浏览器打开游戏，在菜单中选择「安装应用」或「添加到主屏幕」，再从桌面图标启动。";
    install.hidden = !installPrompt;
    help.hidden = false;
  }

  function refresh() {
    const native = nativeActive();
    if (native) immersive = false;
    if (installed) shell.dataset.screenMode = "app";
    else if (native || immersive) shell.dataset.screenMode = native ? "native" : "immersive";
    else delete shell.dataset.screenMode;
    if (!immersive) help.hidden = true;
    root.classList.toggle("patrol-immersive", immersive);
    const label = native ? "退出全屏" : immersive ? "退出沉浸模式" : "进入全屏";
    button.title = label;
    button.setAttribute("aria-label", label);
    caption.textContent = native ? "退出全屏" : immersive ? "退出沉浸" : "全屏";
  }

  function request(action, receiver, entering) {
    function finish() {
      if (pending?.finish !== finish) return;
      window.clearTimeout(timer);
      pending = null;
      if (entering && !nativeActive()) enterImmersive();
      refresh();
    }
    // Older WebKit supplies an event but can return no Promise, including on denial.
    pending = { entering, finish };
    const timer = window.setTimeout(finish, 1500);
    try {
      const result = action.call(receiver);
      if (result?.then) result.then(() => {
        if (nativeActive() === entering) finish();
      }, finish);
      if (nativeActive() === entering) finish();
    } catch {
      finish();
    }
  }

  function changed() {
    if (pending && nativeActive() === pending.entering) pending.finish();
    else refresh();
  }
  function enterAction() {
    if (typeof root.requestFullscreen === "function" && typeof document.exitFullscreen === "function") {
      return document.fullscreenEnabled === false ? null : root.requestFullscreen;
    }
    if (document.webkitFullscreenEnabled === false || !(document.webkitExitFullscreen || document.webkitCancelFullScreen)) return null;
    return root.webkitRequestFullscreen || root.webkitRequestFullScreen;
  }
  for (const event of ["fullscreenchange", "webkitfullscreenchange"]) document.addEventListener(event, changed);
  for (const event of ["fullscreenerror", "webkitfullscreenerror"]) document.addEventListener(event, () => pending?.finish());
  if (mobile && !installed) {
    window.addEventListener("beforeinstallprompt", event => {
      event.preventDefault();
      installPrompt = event;
      install.hidden = false;
    });
  }
  install.addEventListener("click", async () => {
    if (!installPrompt) return;
    const prompt = installPrompt;
    installPrompt = null;
    install.hidden = true;
    try {
      const result = await prompt.prompt();
      if ((result ?? await prompt.userChoice).outcome === "accepted") help.hidden = true;
    } catch {
      // The manual steps remain available when the install prompt is dismissed.
    }
  });
  document.getElementById("fullscreen-help-close").addEventListener("click", () => {
    help.hidden = true;
    button.focus({preventScroll: true});
  });
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || !immersive) return;
    event.preventDefault();
    event.stopPropagation();
    immersive = false;
    refresh();
  });
  button.addEventListener("click", () => {
    if (pending) return;
    if (nativeActive()) {
      const exit = document.fullscreenElement ? document.exitFullscreen :
        document.webkitExitFullscreen || document.webkitCancelFullScreen;
      if (exit) request(exit, document, false);
      return;
    }
    if (immersive) immersive = false;
    else {
      const enter = enterAction();
      // Click activation is needed by both APIs, so make the request synchronously.
      if (enter) {
        request(enter, root, true);
        return;
      }
      enterImmersive();
    }
    refresh();
  });
  button.hidden = installed;
  button.disabled = false;
  refresh();
})();
