/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./ipcPlugins";
import "./settings";
import "./updater";
import "./xcordUpdater";

import { debounce } from "@shared/debounce";
import { IpcEvents } from "@shared/IpcEvents";
import { isSuspiciousUrl, isTrackerUrl, redactSensitive, stripTrackingFromUrl } from "@shared/opsec";
import { spawn } from "child_process";
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, type MessageBoxOptions, nativeTheme, screen, type Session, session, shell, systemPreferences, type WebContents, WebContentsView } from "electron";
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

// Repair path only: re-runs the installer already present on this machine (no download,
// no new installer). The normal update flow is the in-place updater in ./xcordUpdater.
ipcMain.handle(IpcEvents.RUN_INSTALLER, () => {
    const installer = [
        join(DATA_DIR, "xCordInstaller.exe"),
        join(DATA_DIR, "update.cmd"),
        join(DATA_DIR, "install-xcord.cmd")
    ].find(existsSync);
    if (!installer) return false;

    const isScript = installer.endsWith(".cmd");
    const child = spawn(installer, isScript ? [] : ["--update", "--silent"], {
        detached: true,
        shell: isScript,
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

const XCORD_WEB_HOME = "https://discord.com/app";
const XCORD_WEB_TOOLBAR_HEIGHT = 48;
const XCORD_WEB_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const XCORD_WEB_PERMISSIONS = new Set([
    "camera", "microphone", "clipboard-read", "clipboard-write", "display-capture",
    "fullscreen", "idle-detection", "mediaKeySystem", "notifications", "speaker-selection"
]);

let xcordWebWindow: BrowserWindow | null = null;
let xcordNavPending = false;

const XCORD_WEB_TOOLBAR_HTML = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<title>xCord Web</title>
<style>
    *, *::before, *::after { box-sizing: border-box; }
    html, body { height: 100%; margin: 0; overflow: hidden; background: #1e1f22; color: #dbdee1;
        font: 500 13px/1 "gg sans", "Segoe UI", system-ui, sans-serif; user-select: none; }
    #bar { height: 48px; display: flex; align-items: center; gap: 6px; padding: 0 8px;
        background: #1e1f22; border-bottom: 1px solid #000; -webkit-app-region: drag; }
    .nav { display: flex; align-items: center; gap: 2px; -webkit-app-region: no-drag; }
    button { height: 30px; min-width: 30px; padding: 0; display: inline-flex; align-items: center; justify-content: center;
        border: 0; border-radius: 8px; background: transparent; color: #b5bac1; cursor: pointer;
        font: inherit; -webkit-app-region: no-drag; transition: background 120ms ease, color 120ms ease; }
    button:hover:not(:disabled) { background: #2b2d31; color: #f2f3f5; }
    button:disabled { opacity: .35; cursor: default; }
    button svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2;
        stroke-linecap: round; stroke-linejoin: round; }
    #mark { width: 28px; height: 28px; flex: none; margin: 0 2px; -webkit-app-region: no-drag; }
    #field { flex: 1; min-width: 0; position: relative; -webkit-app-region: no-drag; }
    #url { width: 100%; height: 32px; padding: 0 14px; border: 1px solid transparent; border-radius: 16px;
        background: #2b2d31; color: #f2f3f5; font: inherit; outline: none; user-select: text; }
    #url:hover { background: #313338; }
    #url:focus { background: #111214; border-color: #5865f2; }
    #progress { position: absolute; left: 14px; right: 14px; bottom: -3px; height: 2px; border-radius: 1px;
        background: #5865f2; opacity: 0; transform: scaleX(0); transform-origin: left; transition: opacity 150ms ease; }
    body.loading #progress { opacity: 1; animation: load 1.1s ease-in-out infinite; }
    @keyframes load { 0% { transform: scaleX(0); } 55% { transform: scaleX(.75); } 100% { transform: scaleX(1); } }
    #win { display: flex; gap: 2px; margin-left: 2px; -webkit-app-region: no-drag; }
    #win button { border-radius: 6px; }
    #close:hover { background: #da373c; color: #fff; }
</style>
</head>
<body>
<div id="bar">
    <svg id="mark" viewBox="0 0 24 24" role="img" aria-label="xCord">
        <path d="M8 3h8a5 5 0 0 1 5 5v13H8a5 5 0 0 1-5-5V8a5 5 0 0 1 5-5Z" fill="#000"/>
        <path d="m8.9 8.9 6.2 6.2M15.1 8.9l-6.2 6.2" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>
    </svg>
    <div class="nav">
        <button id="back" title="Retour" disabled aria-label="Retour"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>
        <button id="forward" title="Suivant" disabled aria-label="Suivant"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button>
        <button id="reload" title="Recharger" aria-label="Recharger"><svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v4h-4"/></svg></button>
        <button id="home" title="Accueil Discord" aria-label="Accueil"><svg viewBox="0 0 24 24"><path d="M4 11l8-7 8 7"/><path d="M6 10v9h12v-9"/></svg></button>
    </div>
    <div id="field">
        <input id="url" spellcheck="false" autocomplete="off" placeholder="Rechercher ou entrer une adresse" aria-label="Adresse">
        <div id="progress"></div>
    </div>
    <div id="win">
        <button id="min" title="Réduire" aria-label="Réduire"><svg viewBox="0 0 24 24"><path d="M6 12h12"/></svg></button>
        <button id="max" title="Agrandir" aria-label="Agrandir"><svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2"/></svg></button>
        <button id="close" title="Fermer" aria-label="Fermer"><svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg></button>
    </div>
</div>
<script>
    const url = document.getElementById("url");
    const back = document.getElementById("back");
    const forward = document.getElementById("forward");
    const HOME = "https://discord.com/app";
    const send = command => console.log("XCORD_" + command);

    function normalize(value) {
        let raw = value.trim();
        if (!raw) return HOME;
        if (!raw.includes("://")) {
            if (!raw.includes(".") || raw.includes(" "))
                return "https://duckduckgo.com/?q=" + encodeURIComponent(raw);
            raw = "https://" + raw;
        }
        try {
            const parsed = new URL(raw);
            if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return HOME;
            return parsed.href;
        } catch {
            return HOME;
        }
    }

    let editing = false;
    url.addEventListener("focus", () => { editing = true; url.select(); });
    url.addEventListener("blur", () => { editing = false; });
    url.addEventListener("keydown", event => {
        if (event.key === "Enter") { send("NAV:" + normalize(url.value)); url.blur(); }
        if (event.key === "Escape") url.blur();
    });

    back.addEventListener("click", () => send("BACK"));
    forward.addEventListener("click", () => send("FORWARD"));
    document.getElementById("reload").addEventListener("click", () => send("RELOAD"));
    document.getElementById("home").addEventListener("click", () => send("NAV:" + HOME));
    document.getElementById("min").addEventListener("click", () => send("MIN"));
    document.getElementById("max").addEventListener("click", () => send("MAX"));
    document.getElementById("close").addEventListener("click", () => send("CLOSE"));

    window.xcordWebUpdate = state => {
        if (!editing) url.value = state.url;
        back.disabled = !state.canGoBack;
        forward.disabled = !state.canGoForward;
        document.body.classList.toggle("loading", state.loading);
        document.title = state.title ? state.title + " — xCord Web" : "xCord Web";
    };
    window.xcordWebFocusUrl = () => { url.focus(); url.select(); };
</script>
</body>
</html>`;

function makeXcordWebSession() {
    const webSession = session.fromPartition("persist:xcord-web", { cache: true });
    webSession.setUserAgent(XCORD_WEB_UA);
    installNoTracking(webSession);

    const isAllowedOrigin = (url: string) => {
        try {
            const host = new URL(url).hostname.toLowerCase();
            return host === "discord.com" || host.endsWith(".discord.com")
                || host === "discordapp.com" || host.endsWith(".discordapp.com");
        } catch {
            return false;
        }
    };
    const canUse = (url: string, permission: string) => isAllowedOrigin(url) && XCORD_WEB_PERMISSIONS.has(permission);

    webSession.setPermissionRequestHandler((webContents, permission, callback) =>
        callback(canUse(webContents.getURL(), permission))
    );
    webSession.setPermissionCheckHandler((webContents, permission) =>
        canUse(webContents?.getURL() ?? XCORD_WEB_HOME, permission)
    );

    return webSession;
}

function xcordWebErrorPage(url: string, description: string) {
    const escape = (value: string) => value.replace(/[&<>"]/g, character =>
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" })[character] ?? character);

    const body = `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<style>html,body{height:100%;margin:0;display:grid;place-items:center;background:#1e1f22;color:#dbdee1;
font:400 14px/1.6 "gg sans","Segoe UI",system-ui,sans-serif;text-align:center}
div{max-width:420px;padding:24px}h1{margin:0 0 8px;font-size:18px;color:#f2f3f5}
code{display:block;margin-top:12px;color:#949ba4;font-size:12px;word-break:break-all}</style></head>
<body><div><h1>Page indisponible</h1><p>${escape(description)}</p><code>${escape(url)}</code></div></body></html>`;

    return "data:text/html;charset=utf-8," + encodeURIComponent(body);
}

/**
 * xCord Web: one window holding its own toolbar, with the site rendered in a child
 * view underneath. Keeping it to a single window means native minimise, maximise and
 * resize all work, instead of two frameless windows chasing each other's bounds.
 */
const openXcordWeb = (initialUrl = XCORD_WEB_HOME) => {
    if (xcordWebWindow && !xcordWebWindow.isDestroyed()) {
        if (xcordWebWindow.isMinimized()) xcordWebWindow.restore();
        xcordWebWindow.focus();
        return;
    }

    const area = screen.getPrimaryDisplay().workArea;
    const width = Math.min(1280, area.width - 80);
    const height = Math.min(860, area.height - 80);

    const win = new BrowserWindow({
        title: "xCord Web",
        x: area.x + Math.round((area.width - width) / 2),
        y: area.y + Math.round((area.height - height) / 2),
        width,
        height,
        minWidth: 560,
        minHeight: 400,
        frame: false,
        show: false,
        darkTheme: true,
        backgroundColor: "#1e1f22",
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
            webSecurity: true,
            spellcheck: false
        }
    });

    const view = new WebContentsView({
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: false,
            webSecurity: true,
            allowRunningInsecureContent: false,
            spellcheck: false,
            session: makeXcordWebSession()
        }
    });

    xcordWebWindow = win;
    win.contentView.addChildView(view);

    const layout = () => {
        if (win.isDestroyed()) return;
        const [contentWidth, contentHeight] = win.getContentSize();
        view.setBounds({
            x: 0,
            y: XCORD_WEB_TOOLBAR_HEIGHT,
            width: contentWidth,
            height: Math.max(0, contentHeight - XCORD_WEB_TOOLBAR_HEIGHT)
        });
    };
    win.on("resize", layout);
    win.on("maximize", layout);
    win.on("unmaximize", layout);
    layout();

    const site = view.webContents;

    const pushToolbarState = () => {
        if (win.isDestroyed() || site.isDestroyed()) return;

        const state = {
            url: site.getURL() || initialUrl,
            title: site.getTitle() || "",
            loading: site.isLoading(),
            canGoBack: site.navigationHistory.canGoBack(),
            canGoForward: site.navigationHistory.canGoForward()
        };
        void win.webContents
            .executeJavaScript(`window.xcordWebUpdate && window.xcordWebUpdate(${JSON.stringify(state)})`)
            .catch(() => { });
    };

    const navigate = (target: string) => {
        if (xcordNavPending || win.isDestroyed() || site.isDestroyed()) return;
        xcordNavPending = true;
        void confirmExternalUrl(target, win).then(allowed => {
            if (!allowed || site.isDestroyed()) {
                xcordNavPending = false;
                pushToolbarState();
                return;
            }
            void site.loadURL(target)
                .catch(error => console.error("[xCord] Failed to load", target, error))
                .finally(() => { xcordNavPending = false; });
        });
    };

    const handleToolbarCommand = (message: string) => {
        if (win.isDestroyed() || site.isDestroyed()) return;

        if (message.startsWith("XCORD_NAV:")) return navigate(message.slice("XCORD_NAV:".length));

        switch (message) {
            case "XCORD_BACK": return void site.navigationHistory.goBack();
            case "XCORD_FORWARD": return void site.navigationHistory.goForward();
            case "XCORD_RELOAD": return void site.reload();
            case "XCORD_MIN": return win.minimize();
            case "XCORD_MAX": return win.isMaximized() ? win.unmaximize() : win.maximize();
            case "XCORD_CLOSE": return win.close();
        }
    };

    // The toolbar is a page we author ourselves with no remote content, so its console
    // lines are a safe one-way channel. Electron changed this event's shape, so read both.
    win.webContents.on("console-message", (...args: any[]) => {
        const first = args[0];
        const message = first && typeof first === "object" && typeof first.message === "string"
            ? first.message
            : String(args[1] ?? "");
        handleToolbarCommand(message);
    });

    for (const event of ["did-start-loading", "did-stop-loading", "did-navigate", "did-navigate-in-page", "page-title-updated"])
        site.on(event as any, () => pushToolbarState());

    site.on("will-navigate", (event, url) => {
        if (xcordNavPending || !isSuspiciousUrl(url) || url === site.getURL()) return;
        event.preventDefault();
        navigate(url);
    });

    site.setWindowOpenHandler(({ url, disposition }) => {
        // Ordinary target=_blank links stay inside xCord Web; an explicit
        // "open in new window" goes to the system browser.
        if (disposition === "new-window") void openExternalChecked(url, win);
        else navigate(url);

        return { action: "deny" };
    });

    site.on("did-fail-load", (_event, errorCode, errorDescription, failedUrl, isMainFrame) => {
        if (!isMainFrame || errorCode === -3) return; // -3 is a load the user cancelled
        console.error("[xCord] Web load failed", errorCode, errorDescription, failedUrl);
        void site.loadURL(xcordWebErrorPage(failedUrl, errorDescription || "La page n'a pas pu être chargée."))
            .catch(() => { });
    });

    site.on("before-input-event", (event, input) => {
        if (input.type !== "keyDown" || win.isDestroyed()) return;

        const control = input.control || input.meta;
        const key = input.key.toLowerCase();

        if (control && key === "l") {
            event.preventDefault();
            void win.webContents.executeJavaScript("window.xcordWebFocusUrl && window.xcordWebFocusUrl()").catch(() => { });
        } else if (control && key === "r") {
            event.preventDefault();
            site.reload();
        } else if (input.alt && input.key === "ArrowLeft") {
            event.preventDefault();
            site.navigationHistory.goBack();
        } else if (input.alt && input.key === "ArrowRight") {
            event.preventDefault();
            site.navigationHistory.goForward();
        }
    });

    win.on("closed", () => {
        if (xcordWebWindow === win) xcordWebWindow = null;
        xcordNavPending = false;
    });

    win.webContents.on("did-finish-load", pushToolbarState);
    win.once("ready-to-show", () => {
        win.show();
        win.focus();
    });

    void win.webContents.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(XCORD_WEB_TOOLBAR_HTML))
        .catch(error => console.error("[xCord] Failed to load the xCord Web toolbar", error));
    void site.loadURL(initialUrl)
        .catch(error => console.error("[xCord] Failed to load", initialUrl, error));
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
