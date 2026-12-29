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
import { isSuspiciousUrl, isTrackerUrl, redactSensitive, stripTrackingFromUrl, TRACKER_PATTERNS, TRACKING_PARAM_PATTERNS } from "@shared/opsec";
import { spawn } from "child_process";
import { app, BrowserView, BrowserWindow, dialog, globalShortcut, ipcMain, type MessageBoxOptions, nativeTheme, screen, type Session, session, shell, systemPreferences, type WebContents, WebContentsView } from "electron";
import { appendFileSync, existsSync, FSWatcher, mkdirSync, readFileSync, watch, writeFileSync } from "fs";
import { open, readdir, readFile } from "fs/promises";
import { release } from "os";
import { join } from "path";

import { registerCspIpcHandlers } from "./csp/manager";
import { getThemeInfo, stripBOM, UserThemeHeader } from "./themes";
import { ALLOWED_PROTOCOLS, DATA_DIR, QUICK_CSS_PATH, SETTINGS_DIR, THEMES_DIR } from "./utils/constants";
import { ensureSafePath } from "./utils/ensureSafePath";
import { makeLinksOpenExternally } from "./utils/externalLinks";

const RENDERER_CSS_PATH = join(__dirname, IS_VESKTOP ? "vencordDesktopRenderer.css" : "renderer.css");

mkdirSync(THEMES_DIR, { recursive: true });

registerCspIpcHandlers();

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

// Repair path only: opens the installer left next to the installed files (no download).
// The normal update flow is the in-place updater in ./xcordUpdater.
ipcMain.handle(IpcEvents.RUN_INSTALLER, () => {
    const installer = join(__dirname, "..", "xCord-Setup.exe");
    if (!existsSync(installer)) return false;

    const child = spawn(installer, { detached: true, stdio: "ignore" });
    child.on("error", error => console.error("[Vyx] Failed to start installer", error));
    child.unref();
    return true;
});

async function confirmExternalUrl(url: string, parent?: BrowserWindow) {
    if (!isSuspiciousUrl(url)) return true;

    const options: MessageBoxOptions = {
        type: "warning",
        title: "Vyx OpSec",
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
        .catch(err => console.error("[Vyx] Failed to open external link", url, err));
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

    // Electron only reads the answer given to callback: without it, the request waits forever.
    // Precise addresses: a filter for all of them would make every request wait for the main process.
    target.webRequest.onBeforeRequest({ urls: [...TRACKER_PATTERNS, ...TRACKING_PARAM_PATTERNS] }, (details, callback) => {
        if (details.resourceType === "mainFrame") {
            const clean = stripTrackingFromUrl(details.url);
            if (clean !== details.url) return callback({ redirectURL: clean });
        }

        if (!isTrackerUrl(details.url)) return callback({});

        if (!loggedTrackers.has(details.url) && loggedTrackers.size < LOG_LIMIT) {
            loggedTrackers.add(details.url);
            console.info("[Vyx:NoTrack] blocked", details.url);
        }
        callback({ cancel: true });
    });

    target.webRequest.onBeforeSendHeaders({ urls: TRACKER_PATTERNS }, (details, callback) => {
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
const XCORD_WEB_DIR = join(DATA_DIR, "web");
const XCORD_WEB_COMMAND = "xcord-web:command";
const XCORD_WEB_STATE = "xcord-web:state";
const XCORD_WEB_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const XCORD_WEB_PERMISSIONS = new Set([
    "camera", "microphone", "clipboard-read", "clipboard-write", "display-capture",
    "fullscreen", "idle-detection", "mediaKeySystem", "notifications", "speaker-selection"
]);

let xcordWebWindow: BrowserWindow | null = null;
let xcordWebCommands: ((command: string, value?: string) => void) | null = null;
let xcordNavPending = false;

const XCORD_WEB_LOG = join(DATA_DIR, "xcord-web.log");

function logWeb(message: string) {
    try {
        appendFileSync(XCORD_WEB_LOG, `${new Date().toISOString()} ${message}\n`, "utf8");
    } catch (error) {
        console.error("[Vyx] Web log failed", error);
    }
}

// Everything lives in the preload: a page script would depend on whatever CSP the
// document ends up with, while a preload always runs.
const XCORD_WEB_PRELOAD = `const { ipcRenderer } = require("electron");

const COMMAND = ${JSON.stringify(XCORD_WEB_COMMAND)};
const STATE = ${JSON.stringify(XCORD_WEB_STATE)};
const HOME = ${JSON.stringify(XCORD_WEB_HOME)};

function send(command, value) {
    ipcRenderer.send(COMMAND, command, value);
}

function normalize(value) {
    let raw = value.trim();
    if (!raw) return HOME;
    if (raw.indexOf("://") === -1) {
        if (raw.indexOf(".") === -1 || raw.indexOf(" ") !== -1)
            return "https://duckduckgo.com/?q=" + encodeURIComponent(raw);
        raw = "https://" + raw;
    }
    try {
        const parsed = new URL(raw);
        return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : HOME;
    } catch (error) {
        return HOME;
    }
}

function wire() {
    const byId = id => document.getElementById(id);
    const url = byId("url");
    const back = byId("back");
    const forward = byId("forward");
    if (!url || !back || !forward) {
        send("log", "toolbar markup missing");
        return;
    }

    let editing = false;
    url.addEventListener("focus", () => { editing = true; url.select(); });
    url.addEventListener("blur", () => { editing = false; });
    url.addEventListener("keydown", event => {
        if (event.key === "Enter") { send("navigate", normalize(url.value)); url.blur(); }
        if (event.key === "Escape") url.blur();
    });

    back.addEventListener("click", () => send("back"));
    forward.addEventListener("click", () => send("forward"));
    byId("reload").addEventListener("click", () => send("reload"));
    byId("home").addEventListener("click", () => send("navigate", HOME));
    byId("min").addEventListener("click", () => send("minimise"));
    byId("max").addEventListener("click", () => send("maximise"));
    byId("close").addEventListener("click", () => send("close"));

    ipcRenderer.on(STATE, (_event, state) => {
        if (!editing) url.value = state.url;
        back.disabled = !state.canGoBack;
        forward.disabled = !state.canGoForward;
        document.body.classList.toggle("loading", state.loading);
        document.title = state.title ? state.title + " — Vyx Web" : "Vyx Web";
        if (state.focusUrl) { url.focus(); url.select(); }
    });

    send("ready");
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire);
else wire();
`;

const XCORD_WEB_TOOLBAR = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<title>Vyx Web</title>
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
        background: #5865f2; opacity: 0; transform-origin: left; transition: opacity 150ms ease; }
    body.loading #progress { opacity: 1; animation: load 1.1s ease-in-out infinite; }
    @keyframes load { 0% { transform: scaleX(0); } 55% { transform: scaleX(.75); } 100% { transform: scaleX(1); } }
    #win { display: flex; gap: 2px; margin-left: 2px; -webkit-app-region: no-drag; }
    #win button { border-radius: 6px; }
    #close:hover { background: #da373c; color: #fff; }
</style>
</head>
<body>
<div id="bar">
    <svg id="mark" viewBox="0 0 100 100" role="img" aria-label="Vyx">
        <path d="M27 0H73A27 27 0 0 1 100 27V100H27A27 27 0 0 1 0 73V27A27 27 0 0 1 27 0Z" fill="#000"/>
        <g transform="translate(17 17) scale(.66)">
            <path d="M9.91,17.31Q8,15 11,15L31,15Q34,15 35.91,17.31L48.09,32Q50,34.31 51.91,32L64.09,17.31Q66,15 69,15L89,15Q92,15 90.09,17.31L51.91,63.38Q50,65.69 48.09,63.38Z" fill="#fff"/>
            <path d="M31.59,56.53Q33.5,54.22 35.41,56.53L44.59,67.6Q46.5,69.91 44.59,72.22L35.91,82.69Q34,85 31,85L11,85Q8,85 9.91,82.69Z" fill="#fff" fill-opacity=".68"/>
            <path d="M90.09,82.69Q92,85 89,85L69,85Q66,85 64.09,82.69L55.41,72.22Q53.5,69.91 55.41,67.6L64.59,56.53Q66.5,54.22 68.41,56.53Z" fill="#fff" fill-opacity=".4"/>
        </g>
    </svg>
    <div class="nav">
        <button id="back" title="Retour" disabled><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>
        <button id="forward" title="Suivant" disabled><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button>
        <button id="reload" title="Recharger"><svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v4h-4"/></svg></button>
        <button id="home" title="Accueil Discord"><svg viewBox="0 0 24 24"><path d="M4 11l8-7 8 7"/><path d="M6 10v9h12v-9"/></svg></button>
    </div>
    <div id="field">
        <input id="url" spellcheck="false" autocomplete="off" placeholder="Rechercher ou entrer une adresse">
        <div id="progress"></div>
    </div>
    <div id="win">
        <button id="min" title="Réduire"><svg viewBox="0 0 24 24"><path d="M6 12h12"/></svg></button>
        <button id="max" title="Agrandir"><svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2"/></svg></button>
        <button id="close" title="Fermer"><svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17"/></svg></button>
    </div>
</div>
</body>
</html>`;

ipcMain.on(XCORD_WEB_COMMAND, (event, command: string, value?: string) => {
    const sender = BrowserWindow.fromWebContents(event.sender);
    if (!sender || sender !== xcordWebWindow) return;

    if (command === "ready" || command === "log") {
        logWeb(`toolbar: ${command}${value ? " " + value : ""}`);
        return;
    }

    logWeb(`command ${command}`);
    xcordWebCommands?.(command, value);
});

function writeXcordWebFiles() {
    mkdirSync(XCORD_WEB_DIR, { recursive: true });

    const toolbar = join(XCORD_WEB_DIR, "toolbar.html");
    const preload = join(XCORD_WEB_DIR, "preload.js");
    writeFileSync(toolbar, XCORD_WEB_TOOLBAR, "utf8");
    writeFileSync(preload, XCORD_WEB_PRELOAD, "utf8");

    return { toolbar, preload };
}

function makeXcordWebSession(partition: string, noTracking: boolean) {
    const webSession = session.fromPartition(partition, { cache: true });
    webSession.setUserAgent(XCORD_WEB_UA);
    if (noTracking) installNoTracking(webSession);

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
 * Vyx Web: one window holding its own toolbar, with the site in a child view below it.
 * The toolbar is a real file driven entirely from its preload, and the window runs in its
 * own session, so nothing Discord does to the default session can make it inert.
 */
const openXcordWeb = (initialUrl = XCORD_WEB_HOME) => {
    if (xcordWebWindow && !xcordWebWindow.isDestroyed()) {
        if (xcordWebWindow.isMinimized()) xcordWebWindow.restore();
        xcordWebWindow.focus();
        return;
    }

    try {
        openXcordWebWindow(initialUrl);
    } catch (error) {
        logWeb(`FATAL ${String(error)}`);
        console.error("[Vyx] Vyx Web failed to open", error);
        void dialog.showMessageBox({
            type: "error",
            title: "Vyx Web",
            message: "Vyx Web n'a pas pu s'ouvrir.",
            detail: `${String(error)}\n\nDétails dans ${XCORD_WEB_LOG}`
        });
    }
};

function openXcordWebWindow(initialUrl: string) {
    const files = writeXcordWebFiles();
    const area = screen.getPrimaryDisplay().workArea;
    const width = Math.min(1280, area.width - 80);
    const height = Math.min(860, area.height - 80);

    logWeb(`open ${initialUrl} (WebContentsView=${typeof WebContentsView === "function"})`);

    const win = new BrowserWindow({
        title: "Vyx Web",
        x: area.x + Math.round((area.width - width) / 2),
        y: area.y + Math.round((area.height - height) / 2),
        width,
        height,
        minWidth: 560,
        minHeight: 400,
        frame: false,
        darkTheme: true,
        backgroundColor: "#1e1f22",
        webPreferences: {
            preload: files.preload,
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: false,
            webSecurity: true,
            spellcheck: false,
            session: makeXcordWebSession("persist:xcord-web-ui", false)
        }
    });

    const viewOptions = {
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: false,
            webSecurity: true,
            allowRunningInsecureContent: false,
            spellcheck: false,
            session: makeXcordWebSession("persist:xcord-web", true)
        }
    };

    // WebContentsView landed in Electron 30; older builds still have BrowserView.
    const useModernView = typeof WebContentsView === "function";
    const view: any = useModernView ? new WebContentsView(viewOptions) : new (BrowserView as any)(viewOptions);

    xcordWebWindow = win;

    if (useModernView) win.contentView.addChildView(view);
    else (win as any).setBrowserView(view);

    const site: Electron.WebContents = view.webContents;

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

    const history = () => site.navigationHistory as Electron.NavigationHistory | undefined;
    const canGoBack = () => history()?.canGoBack() ?? (site as any).canGoBack?.() ?? false;
    const canGoForward = () => history()?.canGoForward() ?? (site as any).canGoForward?.() ?? false;
    const goBack = () => history() ? history()!.goBack() : (site as any).goBack?.();
    const goForward = () => history() ? history()!.goForward() : (site as any).goForward?.();

    const pushState = (extra?: { focusUrl?: boolean; }) => {
        if (win.isDestroyed() || site.isDestroyed()) return;

        win.webContents.send(XCORD_WEB_STATE, {
            url: site.getURL() || initialUrl,
            title: site.getTitle() || "",
            loading: site.isLoading(),
            canGoBack: canGoBack(),
            canGoForward: canGoForward(),
            ...extra
        });
    };

    const navigate = (target: string) => {
        if (xcordNavPending || win.isDestroyed() || site.isDestroyed()) return;

        xcordNavPending = true;
        void confirmExternalUrl(target, win).then(allowed => {
            if (!allowed || site.isDestroyed()) {
                xcordNavPending = false;
                pushState();
                return;
            }
            void site.loadURL(target)
                .catch(error => logWeb(`load failed ${target} ${String(error)}`))
                .finally(() => { xcordNavPending = false; });
        });
    };

    xcordWebCommands = (command, value) => {
        if (win.isDestroyed() || site.isDestroyed()) return;

        switch (command) {
            case "navigate": return value ? navigate(value) : undefined;
            case "back": return void goBack();
            case "forward": return void goForward();
            case "reload": return void site.reload();
            case "minimise": return win.minimize();
            case "maximise": return win.isMaximized() ? win.unmaximize() : win.maximize();
            case "close": return win.close();
        }
    };

    for (const event of ["did-start-loading", "did-stop-loading", "did-navigate", "did-navigate-in-page", "page-title-updated"])
        site.on(event as any, () => pushState());

    site.on("will-navigate", (event, url) => {
        if (xcordNavPending || !isSuspiciousUrl(url) || url === site.getURL()) return;
        event.preventDefault();
        navigate(url);
    });

    site.setWindowOpenHandler(({ url, disposition }) => {
        if (disposition === "new-window") void openExternalChecked(url, win);
        else navigate(url);

        return { action: "deny" };
    });

    site.on("did-fail-load", (_event, errorCode, errorDescription, failedUrl, isMainFrame) => {
        if (!isMainFrame || errorCode === -3) return;
        logWeb(`site failed ${errorCode} ${errorDescription} ${failedUrl}`);
        void site.loadURL(xcordWebErrorPage(failedUrl, errorDescription || "La page n'a pas pu être chargée."))
            .catch(() => { });
    });

    site.on("before-input-event", (event, input) => {
        if (input.type !== "keyDown" || win.isDestroyed()) return;

        const control = input.control || input.meta;
        const key = input.key.toLowerCase();

        if (control && key === "l") {
            event.preventDefault();
            pushState({ focusUrl: true });
        } else if (control && key === "r") {
            event.preventDefault();
            site.reload();
        } else if (input.alt && input.key === "ArrowLeft") {
            event.preventDefault();
            goBack();
        } else if (input.alt && input.key === "ArrowRight") {
            event.preventDefault();
            goForward();
        }
    });

    win.webContents.on("preload-error", (_event, path, error) => logWeb(`preload-error ${path} ${String(error)}`));
    win.webContents.on("did-fail-load", (_event, code, description) => logWeb(`toolbar failed ${code} ${description}`));
    win.webContents.on("render-process-gone", (_event, details) => logWeb(`toolbar gone ${details.reason}`));
    win.webContents.on("did-finish-load", () => {
        logWeb("toolbar loaded");
        pushState();
    });

    win.on("closed", () => {
        if (xcordWebWindow === win) xcordWebWindow = null;
        xcordWebCommands = null;
        xcordNavPending = false;
        logWeb("closed");
    });

    void win.loadFile(files.toolbar)
        .catch(error => logWeb(`toolbar load threw ${String(error)}`));
    void site.loadURL(initialUrl)
        .catch(error => logWeb(`site load threw ${String(error)}`));

    win.focus();
}

app.whenReady().then(() => {
    installNoTracking(session.defaultSession);
    globalShortcut.register("Control+Alt+W", () => openXcordWeb());
});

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
    const title = "Vyx QuickCSS Editor";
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
