/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./ipcPlugins";
import "./settings";
import "./updater";

import { debounce } from "@shared/debounce";
import { IpcEvents } from "@shared/IpcEvents";
import { isSuspiciousUrl, isTrackerUrl, redactSensitive, stripTrackingFromUrl } from "@shared/opsec";
import { spawn } from "child_process";
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, type MessageBoxOptions, nativeTheme, screen, type Session, session, shell, systemPreferences, type WebContents } from "electron";
import { existsSync, FSWatcher, mkdirSync, readFileSync, watch, writeFileSync } from "fs";
import { open, readdir, readFile } from "fs/promises";
import { release } from "os";
import { join } from "path";

import { initBotManager, registerBotManagerIpc } from "./botManager";
import { registerCspIpcHandlers } from "./csp/manager";
import { getThemeInfo, stripBOM, UserThemeHeader } from "./themes";
import { ALLOWED_PROTOCOLS, DATA_DIR, QUICK_CSS_PATH, SETTINGS_DIR, THEMES_DIR } from "./utils/constants";
import { ensureSafePath } from "./utils/ensureSafePath";
import { makeLinksOpenExternally } from "./utils/externalLinks";

const RENDERER_CSS_PATH = join(__dirname, IS_VESKTOP ? "vencordDesktopRenderer.css" : "renderer.css");

mkdirSync(THEMES_DIR, { recursive: true });

registerCspIpcHandlers();
registerBotManagerIpc();

function readCss() {
    return readFile(QUICK_CSS_PATH, "utf-8").catch(() => "");
}

async function listThemes(): Promise<UserThemeHeader[]> {
    const files = await readdir(THEMES_DIR).catch(() => []);

    const themeInfo: UserThemeHeader[] = [];

    for (const fileName of files) {
        if (!fileName.endsWith(".css")) continue;

        const data = await getThemeData(fileName).then(stripBOM).catch(() => null);
        if (data == null) continue;

        themeInfo.push(getThemeInfo(data, fileName));
    }

    return themeInfo;
}

function getThemeData(fileName: string) {
    fileName = fileName.replace(/\?v=\d+$/, "");
    const safePath = ensureSafePath(THEMES_DIR, fileName);
    if (!safePath) return Promise.reject(`Unsafe path ${fileName}`);
    return readFile(safePath, "utf-8");
}

ipcMain.handle(IpcEvents.OPEN_QUICKCSS, () => shell.openPath(QUICK_CSS_PATH));

ipcMain.handle(IpcEvents.RUN_INSTALLER, () => {
    const installer = [join(DATA_DIR, "update.cmd"), join(DATA_DIR, "install-xcord.cmd")].find(existsSync);
    if (!installer) return false;

    const child = spawn(installer, [], {
        detached: true,
        shell: installer.endsWith(".cmd"),
        stdio: "ignore",
        windowsHide: true
    });
    child.on("error", error => console.error("[xCord] Failed to start installer", error));
    child.unref();
    return true;
});

async function confirmExternalUrl(url: string, parent?: BrowserWindow) {
    if (!isSuspiciousUrl(url)) return true;

    const options: MessageBoxOptions = {
        type: "warning",
        title: "xCord OpSec",
        message: "Lien suspect",
        detail: `${redactSensitive(url)}\n\nCe lien peut être une tentative de phishing ou de suivi.`,
        buttons: ["Annuler", "Ouvrir quand même"],
        defaultId: 0,
        cancelId: 0
    };
    const response = parent && !parent.isDestroyed()
        ? await dialog.showMessageBox(parent, options)
        : await dialog.showMessageBox(options);
    return response.response === 1;
}

function validateExternalUrl(url: string) {
    let protocol: string;
    try {
        protocol = new URL(url).protocol;
    } catch {
        throw "Malformed URL";
    }
    if (!ALLOWED_PROTOCOLS.includes(protocol)) throw "Disallowed protocol.";
    return protocol;
}

async function openExternalChecked(url: string, parent?: BrowserWindow) {
    validateExternalUrl(url);
    if (!(await confirmExternalUrl(url, parent))) return;
    if (parent?.isDestroyed()) return;

    await shell.openExternal(url)
        .catch(err => console.error("[xCord] Failed to open external link", url, err));
}

ipcMain.handle(IpcEvents.OPEN_EXTERNAL, async (_, url) => {
    await openExternalChecked(url);
});

const trackedSessions = new WeakSet<Session>();
const loggedTrackers = new Set<string>();
const LOG_LIMIT = 100;

function installNoTracking(target: Session) {
    if (trackedSessions.has(target)) return;
    trackedSessions.add(target);

    target.webRequest.onBeforeRequest({ urls: ["*://*/*"] }, details => {
        if (details.resourceType === "mainFrame") {
            const clean = stripTrackingFromUrl(details.url);
            if (clean !== details.url) return { redirectURL: clean };
        }

        if (!isTrackerUrl(details.url)) return;

        if (!loggedTrackers.has(details.url) && loggedTrackers.size < LOG_LIMIT) {
            loggedTrackers.add(details.url);
            console.info("[xCord:NoTrack] blocked", details.url);
        }
        return { cancel: true };
    });

    target.webRequest.onBeforeSendHeaders({ urls: ["*://*/*"] }, (details, callback) => {
        if (!isTrackerUrl(details.url)) return callback({ requestHeaders: details.requestHeaders });

        for (const header of Object.keys(details.requestHeaders)) {
            if (/^(referer|origin|x-forwarded-for|x-client-trace-id|x-request-id)$/i.test(header)) {
                delete details.requestHeaders[header];
            }
        }
        callback({ requestHeaders: details.requestHeaders });
    });
}

app.on("web-contents-created", (_event, contents) => installNoTracking(contents.session));

let xcordWebWindow: BrowserWindow | null = null;
let xcordWebToolbar: BrowserWindow | null = null;
let xcordNavPending = false;

const openXcordWeb = (initialUrl = "https://discord.com/app") => {
    if (xcordWebWindow && !xcordWebWindow.isDestroyed()) {
        xcordWebWindow.focus();
        return;
    }

    const toolbarHeight = 44;
    const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    const webSession = session.fromPartition("persist:xcord-web", { cache: true });
    webSession.setUserAgent(ua);
    installNoTracking(webSession);

    const webPermissions = new Set([
        "camera", "microphone", "clipboard-read", "clipboard-write", "display-capture",
        "fullscreen", "idle-detection", "mediaKeySystem", "notifications", "speaker-selection"
    ]);
    const isWebOriginAllowed = (url: string) => {
        try {
            const host = new URL(url).hostname.toLowerCase();
            return host === "discord.com" || host.endsWith(".discord.com") || host === "discordapp.com" || host.endsWith(".discordapp.com");
        } catch {
            return false;
        }
    };
    const canUsePermission = (url: string, permission: string) => isWebOriginAllowed(url) && webPermissions.has(permission);
    webSession.setPermissionRequestHandler((webContents, permission, callback) =>
        callback(canUsePermission(webContents.getURL(), permission))
    );
    webSession.setPermissionCheckHandler((webContents, permission) =>
        canUsePermission(webContents?.getURL() ?? "https://discord.com/", permission)
    );

    const toolbarHtml = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>xCord Web</title>
<style>
    html, body { height: 100%; margin: 0; background: #313338; color: #dbdee1; font-family: "gg sans", "Segoe UI", sans-serif; overflow: hidden; }
    #bar { height: 44px; display: flex; align-items: center; gap: 6px; padding: 6px 10px; box-sizing: border-box; background: #313338; border-bottom: 1px solid #1e1f22; -webkit-app-region: drag; }
    #bar button { height: 30px; min-width: 30px; border: 0; border-radius: 6px; background: #2b2d31; color: #dbdee1; cursor: pointer; font-size: 14px; font-weight: 600; -webkit-app-region: no-drag; }
    #bar button:hover { background: #404249; }
    #url { flex: 1; height: 30px; padding: 0 12px; border: 1px solid #1e1f22; border-radius: 15px; outline: none; background: #1e1f22; color: #f2f3f5; font: inherit; -webkit-app-region: no-drag; }
    #url:focus { border-color: #5865f2; box-shadow: 0 0 0 2px rgba(88,101,242,.35); }
    #go { min-width: auto; padding: 0 14px; background: #5865f2; color: #fff; }
    #go:hover { background: #4752c4; }
    #win { margin-left: auto; display: flex; gap: 4px; }
    #close:hover { background: #da373c; color: #fff; }
    #logo { width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; -webkit-app-region: no-drag; }
</style>
</head>
<body>
<div id="bar">
    <span id="logo" title="xCord"><svg role="img" aria-label="xCord" width="24" height="24" viewBox="0 0 24 24"><rect width="24" height="24" rx="5" fill="#000000"/><path fill="#ffffff" d="M5.8 4.8h3.6L12 8.7l2.6-3.9h3.6l-4.8 6.7 4.9 7.7h-3.6L12 14.3 8.7 19.1H5.1l4.9-7.7L5.8 4.8Z"/><path fill="#ffffff" d="M17.2 16.6h5v5l-5-5Z"/></svg></span>
    <button id="back" title="Retour">←</button>
    <button id="forward" title="Avant">→</button>
    <button id="reload" title="Recharger">⟳</button>
    <input id="url" value=${JSON.stringify(initialUrl)} spellcheck="false" placeholder="Rechercher ou entrer une URL">
    <button id="go" title="Aller">Aller</button>
    <div id="win">
        <button id="min" title="Minimiser">−</button>
        <button id="max" title="Agrandir">□</button>
        <button id="close" title="Fermer">×</button>
    </div>
</div>
<script>
    const url = document.getElementById("url");
    const HOME = "https://discord.com/app";

    function normalize(value) {
        let raw = value.trim();
        if (!raw) return HOME;
        if (raw.indexOf("://") === -1) {
            if (raw.indexOf(".") === -1) return HOME;
            raw = "https://" + raw;
        }
        try {
            const parsed = new URL(raw);
            if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("bad protocol");
            return parsed.href;
        } catch {
            return HOME;
        }
    }

    let urlDirty = false;
    url.addEventListener("focus", () => { urlDirty = true; });
    url.addEventListener("blur", () => { urlDirty = false; });
    url.addEventListener("input", () => { urlDirty = true; });

    function go() { console.log("XCORD_NAV:" + normalize(url.value)); }

    document.getElementById("go").addEventListener("click", go);
    url.addEventListener("keydown", event => { if (event.key === "Enter") go(); });
    document.getElementById("back").addEventListener("click", () => console.log("XCORD_BACK"));
    document.getElementById("forward").addEventListener("click", () => console.log("XCORD_FORWARD"));
    document.getElementById("reload").addEventListener("click", () => console.log("XCORD_RELOAD"));
    document.getElementById("min").addEventListener("click", () => console.log("XCORD_MIN"));
    document.getElementById("max").addEventListener("click", () => console.log("XCORD_MAX"));
    document.getElementById("close").addEventListener("click", () => console.log("XCORD_CLOSE"));
    window.xcordUpdate = (value, pageTitle) => {
        if (!urlDirty) url.value = value;
        document.title = pageTitle ? pageTitle + " - xCord Web" : "xCord Web";
    };
</script>
</body>
</html>`;

    const display = screen.getPrimaryDisplay().workArea;
    const width = Math.min(1200, display.width - 40);
    const height = Math.min(828, display.height - toolbarHeight - 40);
    const x = display.x + Math.round((display.width - width) / 2);
    const y = display.y + Math.round((display.height - toolbarHeight - height) / 2);

    const site = new BrowserWindow({
        title: "xCord Web",
        x,
        y: y + toolbarHeight,
        width,
        height,
        frame: false,
        resizable: true,
        minWidth: 480,
        minHeight: 320,
        darkTheme: true,
        backgroundColor: "#1e1f22",
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: false,
            webSecurity: true,
            allowRunningInsecureContent: false,
            spellcheck: false,
            session: webSession
        }
    });
    const toolbar = new BrowserWindow({
        x,
        y,
        width,
        height: toolbarHeight,
        frame: false,
        resizable: false,
        movable: true,
        skipTaskbar: true,
        alwaysOnTop: true,
        backgroundColor: "#313338",
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: false,
            webSecurity: true,
            allowRunningInsecureContent: false
        }
    });
    toolbar.setMaximumSize(10000, toolbarHeight);
    toolbar.setMinimumSize(480, toolbarHeight);

    xcordWebWindow = site;
    xcordWebToolbar = toolbar;

    let pseudoMax = false;
    let savedBounds = { x, y: y + toolbarHeight, width, height };
    let siteHeight = height;
    let syncing = false;
    const syncSite = () => {
        if (syncing || site.isDestroyed() || toolbar.isDestroyed() || pseudoMax) return;
        const bounds = toolbar.getBounds();
        syncing = true;
        site.setBounds({ x: bounds.x, y: bounds.y + toolbarHeight, width: bounds.width, height: siteHeight });
        syncing = false;
    };
    const syncToolbar = () => {
        if (syncing || site.isDestroyed() || toolbar.isDestroyed() || pseudoMax) return;
        const bounds = site.getBounds();
        siteHeight = bounds.height;
        syncing = true;
        toolbar.setBounds({ x: bounds.x, y: bounds.y - toolbarHeight, width: bounds.width, height: toolbarHeight });
        syncing = false;
    };
    toolbar.on("move", syncSite);
    site.on("move", syncToolbar);
    site.on("resize", syncToolbar);
    site.on("minimize", () => toolbar.hide());
    site.on("restore", () => { toolbar.show(); syncToolbar(); });
    site.on("closed", () => {
        if (xcordWebWindow === site) xcordWebWindow = null;
        if (!toolbar.isDestroyed()) toolbar.close();
    });
    toolbar.on("closed", () => {
        if (xcordWebToolbar === toolbar) xcordWebToolbar = null;
        if (!site.isDestroyed()) site.close();
    });
    syncToolbar();

    toolbar.webContents.on("console-message", (_event, _level, message) => {
        if (site.isDestroyed()) return;
        if (message.startsWith("XCORD_NAV:")) {
            if (xcordNavPending) return;
            const target = message.slice("XCORD_NAV:".length);
            xcordNavPending = true;
            void confirmExternalUrl(target, toolbar).then(ok => {
                if (!ok || site.isDestroyed()) {
                    xcordNavPending = false;
                    return;
                }
                void site.webContents.loadURL(target)
                    .catch(err => console.error("[xCord] Failed to load", target, err))
                    .finally(() => { xcordNavPending = false; });
                site.focus();
            });
        } else if (message === "XCORD_BACK") {
            site.webContents.goBack();
            site.focus();
        } else if (message === "XCORD_FORWARD") {
            site.webContents.goForward();
            site.focus();
        } else if (message === "XCORD_RELOAD") {
            site.webContents.reload();
            site.focus();
        } else if (message === "XCORD_MIN") {
            site.minimize();
        } else if (message === "XCORD_MAX") {
            if (pseudoMax) {
                pseudoMax = false;
                siteHeight = savedBounds.height;
                toolbar.setBounds({ x: savedBounds.x, y: savedBounds.y - toolbarHeight, width: savedBounds.width, height: toolbarHeight });
                site.setBounds(savedBounds);
            } else {
                savedBounds = site.getBounds();
                siteHeight = display.height - toolbarHeight;
                pseudoMax = true;
                toolbar.setBounds({ x: display.x, y: display.y, width: display.width, height: toolbarHeight });
                site.setBounds({ x: display.x, y: display.y + toolbarHeight, width: display.width, height: siteHeight });
            }
        } else if (message === "XCORD_CLOSE") {
            site.close();
        }
    });

    site.webContents.on("will-navigate", (event, url) => {
        if (xcordNavPending || !isSuspiciousUrl(url) || url === site.webContents.getURL()) return;
        event.preventDefault();
        xcordNavPending = true;
        void confirmExternalUrl(url, site).then(ok => {
            if (!ok || site.isDestroyed()) {
                xcordNavPending = false;
                return;
            }
            void site.webContents.loadURL(url)
                .catch(err => console.error("[xCord] Failed to load", url, err))
                .finally(() => { xcordNavPending = false; });
        });
    });
    site.webContents.on("did-fail-load", (_event, errorCode, errorDescription, url) =>
        console.error("[xCord] Web load failed", errorCode, errorDescription, url)
    );
    site.webContents.setWindowOpenHandler(({ url }) => {
        void openExternalChecked(url, site);
        return { action: "deny" };
    });

    let currentUrl = initialUrl;
    let currentTitle = "xCord Web";
    const updateToolbar = (eventUrl?: string, eventTitle?: string) => {
        if (toolbar.isDestroyed()) return;
        if (eventUrl) currentUrl = eventUrl;
        else {
            const url = site.webContents.getURL();
            if (url) currentUrl = url;
        }
        if (eventTitle) currentTitle = eventTitle;
        else {
            const title = site.webContents.getTitle();
            if (title) currentTitle = title;
        }
        toolbar.setTitle(currentTitle ? currentTitle + " - xCord Web" : "xCord Web");
        const target = JSON.stringify(currentUrl);
        const pageTitle = JSON.stringify(currentTitle);
        void toolbar.webContents.executeJavaScript(`window.xcordUpdate && window.xcordUpdate(${target}, ${pageTitle})`).catch(() => { });
    };
    site.webContents.on("did-navigate", (_event, url) => updateToolbar(url));
    site.webContents.on("did-navigate-in-page", (_event, url) => updateToolbar(url));
    site.webContents.on("page-title-updated", (_event, title) => updateToolbar(undefined, title));

    toolbar.webContents.on("did-finish-load", () => updateToolbar());
    void toolbar.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(toolbarHtml))
        .catch(err => console.error("[xCord] Failed to load xCord Web toolbar", err));
    void site.webContents.loadURL(initialUrl)
        .catch(err => console.error("[xCord] Failed to load", initialUrl, err));
    site.focus();
};

app.whenReady().then(() => {
    installNoTracking(session.defaultSession);
    initBotManager();
    globalShortcut.register("Control+Alt+W", () => openXcordWeb());
});

ipcMain.handle(IpcEvents.OPEN_DISCORD_WEB, () => openXcordWeb());

ipcMain.handle(IpcEvents.GET_QUICK_CSS, () => readCss());
ipcMain.handle(IpcEvents.SET_QUICK_CSS, (_, css) =>
    writeFileSync(QUICK_CSS_PATH, css)
);

ipcMain.handle(IpcEvents.GET_THEMES_LIST, () => listThemes());
ipcMain.handle(IpcEvents.GET_THEME_DATA, (_, fileName) => getThemeData(fileName));
ipcMain.handle(IpcEvents.GET_THEME_SYSTEM_VALUES, () => {
    let accentColor = systemPreferences.getAccentColor?.() ?? "";

    if (accentColor.length && accentColor[0] !== "#") {
        accentColor = `#${accentColor}`;
    }

    return {
        "os-accent-color": accentColor
    };
});

ipcMain.handle(IpcEvents.OPEN_THEMES_FOLDER, () => shell.openPath(THEMES_DIR));
ipcMain.handle(IpcEvents.OPEN_SETTINGS_FOLDER, () => shell.openPath(SETTINGS_DIR));

let fsWatchers = [] as FSWatcher[];
let fsWatcherSender: WebContents | null = null;

ipcMain.handle(IpcEvents.INIT_FILE_WATCHERS, ({ sender }) => {
    fsWatchers.forEach(w => w.close());
    fsWatchers = [];
    fsWatcherSender = sender;

    const post = (event: string, data?: unknown) => {
        if (!sender.isDestroyed()) sender.postMessage(event, data);
    };

    void open(QUICK_CSS_PATH, "a+").then(fd => {
        fd.close();
        if (fsWatcherSender !== sender || sender.isDestroyed()) return;
        fsWatchers.push(watch(QUICK_CSS_PATH, { persistent: false }, debounce(async () => {
            post(IpcEvents.QUICK_CSS_UPDATE, await readCss());
        }, 50)));
    }).catch(() => { });

    fsWatchers.push(watch(THEMES_DIR, { persistent: false }, debounce(() => {
        post(IpcEvents.THEME_UPDATE, void 0);
    })));

    if (IS_DEV) {
        fsWatchers.push(watch(RENDERER_CSS_PATH, { persistent: false }, async () => {
            post(IpcEvents.RENDERER_CSS_UPDATE, await readFile(RENDERER_CSS_PATH, "utf-8"));
        }));
    }

    sender.once("destroyed", () => {
        if (fsWatcherSender !== sender) return;
        fsWatchers.forEach(w => w.close());
        fsWatchers = [];
        fsWatcherSender = null;
    });
});

ipcMain.on(IpcEvents.GET_MONACO_THEME, e => {
    e.returnValue = nativeTheme.shouldUseDarkColors ? "vs-dark" : "vs-light";
});

ipcMain.handle(IpcEvents.OPEN_MONACO_EDITOR, async () => {
    const title = "xCord QuickCSS Editor";
    const existingWindow = BrowserWindow.getAllWindows().find(w => w.title === title);
    if (existingWindow && !existingWindow.isDestroyed()) {
        existingWindow.focus();
        return;
    }

    const win = new BrowserWindow({
        title,
        autoHideMenuBar: true,
        darkTheme: true,
        backgroundColor: nativeTheme.shouldUseDarkColors ? "#1e1e1e" : "white",
        webPreferences: {
            preload: join(__dirname, IS_DISCORD_DESKTOP ? "preload.js" : "vencordDesktopPreload.js"),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: false
        }
    });

    // Intercept quit shortcuts so they don't quit the main application
    win.webContents.on("before-input-event", (e, input) => {
        if (input.type !== "keyDown") return;

        const key = input.key.toLowerCase();
        const isQuit = (input.control && !input.alt && !input.shift && key === "q")
            || (input.alt && !input.control && !input.shift && key === "f4");

        if (isQuit) {
            e.preventDefault();
            win.close();
        }
    });

    makeLinksOpenExternally(win);

    await win.loadURL(DESKTOP_MONACO_EDITOR_URL);
});

ipcMain.handle(IpcEvents.GET_RENDERER_CSS, () => readFile(RENDERER_CSS_PATH, "utf-8"));

if (IS_DISCORD_DESKTOP) {
    ipcMain.on(IpcEvents.PRELOAD_GET_RENDERER_JS, e => {
        e.returnValue = readFileSync(join(__dirname, "renderer.js"), "utf-8");
    });
}

ipcMain.on(IpcEvents.SUPPORTS_WINDOWS_MATERIAL, e => {
    e.returnValue = process.platform === "win32" && Number(release().split(".")[2]) >= 22621;
});
