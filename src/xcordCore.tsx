/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { AccountPanel } from "@api/AccountPanel";
import { BadgePosition } from "@api/Badges";
import { addChatBarButton, ChatBarButton } from "@api/ChatButtons";
import { recordConnection } from "@api/LastConnection";
import { useNews } from "@api/News";
import { showNotification } from "@api/Notifications";
import { insertQuickReply } from "@api/QuickReplies";
import { Settings, SettingsStore, useSettings } from "@api/Settings";
import { getXcordDirectoryBadge, getXcordDirectoryBadges, getXcordIdentityBadges, isXcordBadgeHidden, isXcordBadgeId, loadXcordRpc, loadXcordUserRegistry, registerXcordIdentityBadges, setXcordHiddenBadgeIds, syncXcordStatus } from "@api/XcordRpc";
import ErrorBoundary from "@components/ErrorBoundary";
import { BackupRestoreIcon, NotesIcon, PaintbrushIcon, UpdaterIcon } from "@components/Icons";
import { BackupAndRestoreTab, MaintenanceTab, PluginsTab, ThemesTab, ToolsTab, XCordTab } from "@components/settings/tabs";
import InboxDashboard from "@components/xcord/Inbox";
import NewsScreen from "@components/xcord/News";
import { useOpenInbox } from "@components/xcord/Screen";
import { openXcordPage } from "@components/xcord/ui";
import { XCordLogo } from "@components/XCordLogo";
import { openPalette } from "@plugins/commandPalette";
import { isPluginEnabled, setPluginEnabled } from "@plugins/index";
import { WidgetsButton } from "@plugins/widgets/quickDock";
import { isDangerousFileName, isSuspiciousUrl, isTrackerUrl, redactSensitive, sanitizePastedText } from "@shared/opsec";
import { isTruthy } from "@utils/guards";
import { Logger } from "@utils/Logger";
import { canonicalizeFind, canonicalizeReplacement } from "@utils/patches";
import type { WebpackRequire } from "@vencord/discord-types/webpack";
import { findComponentByCodeLazy, findModuleId, onceReady, waitFor, wreq } from "@webpack";
import { Flux, PresenceStore, React, ReactDOM, RestAPI, useEffect, useRef, UserStore, useState } from "@webpack/common";

import gitHash from "~git-hash";

import { waitForStore } from "./webpack/common/internal";
import { patches } from "./webpack/patchWebpack";

function addCorePatch(patch: any) {
    canonicalizeFind(patch);
    const replacement = Array.isArray(patch.replacement) ? patch.replacement : [patch.replacement];
    for (const r of replacement) canonicalizeReplacement(r, "window.xCordCore");
    patches.push({ ...patch, replacement, plugin: "xCordCore" });
}

const noTrackLogger = new Logger("Vyx:NoTrack", "#666666");
let xcordFluxDispatcher: any;
let badgeCustomizationStore: any;

waitFor(["dispatch", "subscribe"], dispatcher => {
    xcordFluxDispatcher = dispatcher;
    dispatcher.subscribe("TRACK", (event: any) => event?.resolve?.());
    dispatcher.subscribe("USER_PROFILE_SETTINGS_SET_PENDING_CHANGES", (event: any) => {
        const pending = event?.pendingBadgeHiddenBadges;
        if (!Array.isArray(pending)) return;

        void setXcordHiddenBadgeIds(pending.filter(isXcordBadgeId));
    });
});

registerXcordIdentityBadges();

// Les tâches non critiques sont différées après le démarrage de Discord :
// l'interface s'affiche vite, puis Vyx fait son travail d'arrière-plan.
setTimeout(() => void recordConnection(), 2500);
setTimeout(() => void loadXcordUserRegistry(), 4500);

let userProfileSettingsStore: any;

function getBadgeCustomizationStore() {
    if (badgeCustomizationStore === undefined) {
        try {
            const id = findModuleId("hiddenOrder:[]");
            badgeCustomizationStore = id ? wreq(id as any)?.A ?? null : null;
        } catch {
            badgeCustomizationStore = null;
        }
    }

    return badgeCustomizationStore;
}

function getDiscordHiddenBadgeIds() {
    const hiddenOrder = getBadgeCustomizationStore()?.getState?.()?.hiddenOrder;
    return Array.isArray(hiddenOrder) ? hiddenOrder.filter(isXcordBadgeId) : undefined;
}

waitForStore("UserProfileSettingsStore", store => {
    userProfileSettingsStore = store;
});

// The RPC text and the user-badge marker share one custom status, so a single sync
// applies both; retry a few times because the settings endpoint can refuse right after login.
async function syncStatusWithRetry() {
    for (let attempt = 0; attempt < 5; attempt++) {
        try {
            await syncXcordStatus();
            return;
        } catch (error) {
            if (attempt === 4) {
                noTrackLogger.error("Statut Vyx non appliqué", error);
                return;
            }
            await new Promise(resolve => setTimeout(resolve, 2000));
        }
    }
}

// Only once connected, and only if the user asked for it: Vyx never touches the status on its own.
void onceReady.then(() => setTimeout(() => void loadXcordRpc().then(() => {
    if (Settings.xcordRpcEnabled || Settings.xcordStatusBadge) void syncStatusWithRetry();
}), 5500));

for (const key of ["xcordRpcEnabled", "xcordRpcText", "xcordStatusBadge"] as const) {
    SettingsStore.addChangeListener(key, () => void syncXcordStatus());
}

function xcordAnalyticsTrackingStoreMaker() {
    class AnalyticsTrackingStoreStub extends Flux.Store {
        static displayName = "AnalyticsTrackingStore";

        requestDrain() { }

        async submitEventsImmediately(): Promise<never> {
            const body = { message: "Analytics tracking is disabled by Vyx", code: 0 };
            throw {
                ok: false,
                status: 500,
                body,
                headers: {},
                text: JSON.stringify(body)
            };
        }
    }

    return new AnalyticsTrackingStoreStub(xcordFluxDispatcher);
}

function disableXcordSentry() {
    Object.defineProperty(Function.prototype, "d", {
        configurable: true,

        set(this: WebpackRequire, esmDeclareFunc: WebpackRequire["d"]) {
            Object.defineProperty(this, "d", {
                value: esmDeclareFunc,
                configurable: true,
                enumerable: true,
                writable: true
            });

            const { stack } = new Error();
            if (this.c != null || !stack?.includes("http") || !String(this).includes("exports:{}")) return;

            const assetPath = stack.match(/http.+?(?=:\d+?:\d+?$)/m)?.[0];
            if (!assetPath) return;

            // The name is enough for the known files. Reading an unknown one again blocks the startup.
            if (assetPath.includes("/fast-connect.")) return;
            if (!assetPath.includes("/sentry.")) {
                const srcRequest = new XMLHttpRequest();
                srcRequest.open("GET", assetPath, false);
                srcRequest.send();
                if (!srcRequest.responseText.includes(".DiscordSentry=")) return;
            }

            noTrackLogger.info("Sentry désactivé");
            Reflect.deleteProperty(Function.prototype, "d");
            Reflect.deleteProperty(window, "DiscordSentry");
            throw new Error("Sentry disabled by Vyx");
        }
    });

    Object.defineProperty(window, "DiscordSentry", {
        configurable: true,

        set() {
            noTrackLogger.error("Sentry non désactivé, suppression de secours");
            Reflect.deleteProperty(Function.prototype, "d");
            Reflect.deleteProperty(window, "DiscordSentry");
        }
    });
}

function installRendererNoTrack() {
    const w = window as any;
    if (w.__xcordNoTrackRenderer) return;
    w.__xcordNoTrackRenderer = true;

    const nativeFetch = w.fetch.bind(w);
    w.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input instanceof Request ? input.url : String(input);
        if (isTrackerUrl(url)) return Promise.reject(new TypeError("Bloqué par Vyx:NoTrack"));
        return nativeFetch(input, init);
    };

    const nativeOpen = XMLHttpRequest.prototype.open;
    const nativeSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (...args: any[]) {
        (this as any).__xcordNoTrackBlocked = isTrackerUrl(String(args[1]));
        return (nativeOpen as any).apply(this, args);
    };
    XMLHttpRequest.prototype.send = function (...args: any[]) {
        if ((this as any).__xcordNoTrackBlocked) {
            setTimeout(() => this.abort(), 0);
            return;
        }
        return (nativeSend as any).apply(this, args);
    };

    const nativeBeacon = navigator.sendBeacon?.bind(navigator);
    if (nativeBeacon) {
        navigator.sendBeacon = (url: string | URL, data?: BodyInit | null) =>
            isTrackerUrl(String(url)) ? false : nativeBeacon(url, data);
    }
}

installRendererNoTrack();

try {
    disableXcordSentry();
} catch (error) {
    noTrackLogger.error("Sentry disable initialization failed", error);
}

const HeaderBarIcon = findComponentByCodeLazy(".HEADER_BAR_BADGE_BOTTOM,", 'position:"bottom"');

function NewsIcon({ unread }: { unread: boolean; }) {
    return (
        <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="xcord-news-icon" aria-hidden="true">
            <path d="M3.5 10v4A1.5 1.5 0 0 0 5 15.5h3l8.5 4v-15l-8.5 4H5A1.5 1.5 0 0 0 3.5 10Z" />
            <path d="M8 15.5v3.7a1.3 1.3 0 0 0 1.3 1.3h1.2M20.5 9.5v5" strokeOpacity=".5" />
            {unread && <circle cx="19" cy="5" r="4.5" fill="var(--status-danger, #da373c)" stroke="none" />}
        </svg>
    );
}

function NewsButton() {
    const [open, setOpen] = useState(false);
    const { items, read } = useNews();
    const unread = items.some(item => !read.includes(item.id));
    return (
        <>
            <HeaderBarIcon
                className="xcord-news-btn"
                onClick={() => setOpen(true)}
                tooltip={unread ? "Nouvelle annonce" : "Annonces"}
                icon={() => <NewsIcon unread={unread} />}
            />
            {open && (
                <ErrorBoundary noop>
                    <NewsScreen onClose={() => setOpen(false)} />
                </ErrorBoundary>
            )}
        </>
    );
}

function InboxIcon() {
    return (
        <svg width={18} height={18} viewBox="0 0 24 24" fill="none" className="xcord-inbox-icon" aria-hidden="true">
            <path
                d="M3 13.5 5.4 6A2 2 0 0 1 7.3 4.6h9.4A2 2 0 0 1 18.6 6l2.4 7.5v3.9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3.9Zm0 0h4.7L9.2 16h5.6l1.5-2.5H21"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
            />
        </svg>
    );
}

function InboxButton() {
    const [open, setOpen] = useState(false);
    useOpenInbox(() => setOpen(true));
    return (
        <>
            <HeaderBarIcon
                className="xcord-inbox-btn"
                onClick={() => setOpen(true)}
                tooltip="Inbox Vyx"
                icon={() => <InboxIcon />}
            />
            {open && (
                <ErrorBoundary noop>
                    <InboxDashboard onClose={() => setOpen(false)} />
                </ErrorBoundary>
            )}
        </>
    );
}

function PluginIcon() {
    return (
        <svg width={20} height={20} viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
                d="M10 3a2.5 2.5 0 0 1 5 0v1h3a1 1 0 0 1 1 1v3h1a2.5 2.5 0 0 1 0 5h-1v3a1 1 0 0 1-1 1h-3v1a2.5 2.5 0 0 1-5 0v-1H7a1 1 0 0 1-1-1v-3H5a2.5 2.5 0 0 1 0-5h1V5a1 1 0 0 1 1-1h3V3Z"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
            />
        </svg>
    );
}

const xcordClearedChannels = new Set<string>();
const xcordClearStyles = new Map<string, HTMLStyleElement>();

function addXcordClearStyle(channelId: string) {
    if (!/^\d+$/.test(channelId) || xcordClearStyles.has(channelId)) return;

    const style = document.createElement("style");
    style.id = `xcord-dm-clear-style-${channelId}`;
    style.textContent = `li[id^="chat-messages-${channelId}-"]{display:none!important}`;
    document.head.append(style);
    xcordClearStyles.set(channelId, style);
}

function setXcordClearedChannel(channelId: string | null) {
    if (!channelId) {
        xcordClearedChannels.clear();
        for (const style of xcordClearStyles.values()) style.remove();
        xcordClearStyles.clear();
        return;
    }

    if (!xcordClearedChannels.has(channelId)) {
        addXcordClearStyle(channelId);
        xcordClearedChannels.add(channelId);
    }
}

function clearXcordChannel(channelId: string) {
    xcordClearedChannels.delete(channelId);
    xcordClearStyles.get(channelId)?.remove();
    xcordClearStyles.delete(channelId);
}

let xcordDeleteActive = false;
let xcordProgressRoot: HTMLDivElement | null = null;

function showDeleteProgress(total: number) {
    xcordProgressRoot?.remove();

    const root = document.createElement("div");
    root.className = "xcord-delete-progress";

    const head = document.createElement("div");
    head.className = "xcord-delete-progress-head";
    const title = document.createElement("span");
    title.textContent = "Suppression Vyx...";
    head.append(title);

    const count = document.createElement("div");
    count.className = "xcord-delete-progress-count";
    count.textContent = `0 / ${total} message(s)`;

    const track = document.createElement("div");
    track.className = "xcord-delete-progress-track";
    const fill = document.createElement("div");
    track.append(fill);

    root.append(head, count, track);
    document.body.append(root);
    xcordProgressRoot = root;
}

function updateDeleteProgress(deleted: number, total: number, active = true) {
    if (!xcordProgressRoot) return;

    const title = xcordProgressRoot.querySelector(".xcord-delete-progress-head > span");
    const count = xcordProgressRoot.querySelector(".xcord-delete-progress-count");
    const fill = xcordProgressRoot.querySelector(".xcord-delete-progress-track > div") as HTMLDivElement | null;

    if (title) title.textContent = active ? "Suppression Vyx..." : "Suppression terminée";
    if (count) count.textContent = `${deleted} / ${total} message(s)`;
    if (fill) fill.style.width = `${total ? deleted / total * 100 : 0}%`;

    if (!active) {
        const head = xcordProgressRoot.querySelector(".xcord-delete-progress-head");
        if (head && !head.querySelector("button")) {
            const close = document.createElement("button");
            close.type = "button";
            close.setAttribute("aria-label", "Fermer");
            close.textContent = "×";
            close.addEventListener("click", () => {
                xcordProgressRoot?.remove();
                xcordProgressRoot = null;
            });
            head.append(close);
        }
    }
}

async function opsecNotify(body: string) {
    void showNotification({
        title: "Vyx OpSec",
        body: redactSensitive(body),
        color: "var(--background-brand)"
    });
}

function blockSuspiciousAnchor(event: Event) {
    const anchor = (event.target as Element | null)?.closest?.("a");
    const href = anchor?.getAttribute("href");
    if (!href || href.startsWith("#")) return;

    let url: string;
    try {
        url = new URL(href, location.href).toString();
    } catch {
        return;
    }

    if (isSuspiciousUrl(url)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        void opsecNotify("Lien suspect bloqué.");
    }
}

for (const type of ["click", "auxclick", "contextmenu"] as const) {
    document.addEventListener(type, blockSuspiciousAnchor, true);
}

document.addEventListener("paste", event => {
    const target = event.target as HTMLElement | null;
    const editable = target?.isContentEditable || target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
    if (!editable) return;

    const raw = event.clipboardData?.getData("text/plain");
    if (!raw) return;

    const result = sanitizePastedText(raw);
    if (!result.changed) return;

    event.preventDefault();
    document.execCommand("insertText", false, result.text);
    void opsecNotify("Texte collé nettoyé : caractères invisibles et paramètres de tracking retirés.");
}, true);

function blockDangerousFiles(files: FileList | File[] | null | undefined, input?: HTMLInputElement) {
    if (!files?.length) return false;

    const blocked = [...files].filter(file => isDangerousFileName(file.name));
    if (!blocked.length) return false;

    if (input) input.value = "";
    void opsecNotify(`Envoi bloqué : ${blocked.map(file => file.name).join(", ")}`);
    return true;
}

document.addEventListener("change", event => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || input.type !== "file") return;
    blockDangerousFiles(input.files, input);
}, true);

document.addEventListener("drop", event => {
    if (blockDangerousFiles(event.dataTransfer?.files)) {
        event.preventDefault();
        event.stopImmediatePropagation();
    }
}, true);

document.addEventListener("paste", event => {
    if (blockDangerousFiles(event.clipboardData?.files)) {
        event.preventDefault();
        event.stopImmediatePropagation();
    }
}, true);

async function fetchOwnMessages(channelId: string) {
    const currentUserId = UserStore.getCurrentUser()?.id;
    if (!currentUserId) return [];

    const ownMessages = new Map<string, any>();
    let before: string | undefined;

    for (let page = 0; page < 10; page++) {
        const response = await RestAPI.get({
            url: `/channels/${channelId}/messages`,
            query: { limit: 100, _: Date.now(), ...(before ? { before } : {}) }
        });
        const body = response?.body;
        if (!Array.isArray(body) || body.length === 0) break;

        for (const message of body) {
            if (message?.id && message.author?.id === currentUserId) ownMessages.set(message.id, message);
        }

        before = body[body.length - 1]?.id;
        if (body.length < 100 || !before) break;
    }

    return [...ownMessages.values()];
}

function getRetryDelay(error: any, attempt: number) {
    const retryAfter = Number(error?.retryAfter ?? error?.body?.retry_after ?? error?.response?.body?.retry_after ?? 0);
    if (retryAfter > 0) return Math.min(retryAfter * 1000 + 100, 5000);
    return Math.min(400 * (attempt + 1), 2000);
}

const MAX_DELETE_ATTEMPTS = 8;

async function deleteOneMessage(channelId: string, messageId: string) {
    for (let attempt = 0; attempt < MAX_DELETE_ATTEMPTS; attempt++) {
        try {
            await RestAPI.del({ url: `/channels/${channelId}/messages/${messageId}` });
            return true;
        } catch (error: any) {
            if (error?.status === 404 || error?.body?.code === 10008) return true;
            if (attempt === MAX_DELETE_ATTEMPTS - 1) return false;
            await new Promise(resolve => setTimeout(resolve, getRetryDelay(error, attempt)));
        }
    }

    return false;
}

async function deleteMessages(channelId: string, messages: any[], onProgress?: (deleted: number) => void) {
    let deleted = 0;

    for (const message of messages) {
        if (await deleteOneMessage(channelId, message.id)) {
            deleted++;
            onProgress?.(deleted);
        }
        await new Promise(resolve => setTimeout(resolve, 500));
    }

    return deleted;
}

function XCordPluginButton(props: any) {
    const { channel } = props;
    const channelId = channel?.id as string | undefined;
    const isDm = channel?.type === 1 || channel?.type === 3;
    const [open, setOpen] = useState(false);
    const [status, setStatus] = useState("");
    const [cleared, setCleared] = useState(false);
    const [menuPos, setMenuPos] = useState({ left: 0, top: 0 });
    const wrapRef = useRef<HTMLDivElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const { xcordQuickReplies: replies } = useSettings(["plugins.*", "xcordQuickReplies"]);

    useEffect(() => {
        setOpen(false);
        setStatus("");
        setCleared(Boolean(channelId && xcordClearedChannels.has(channelId)));
    }, [channelId]);

    useEffect(() => {
        if (!open) return;

        const onMouseDown = (event: MouseEvent) => {
            const target = event.target as Node;
            if (!wrapRef.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false);
        };

        document.addEventListener("mousedown", onMouseDown);
        return () => document.removeEventListener("mousedown", onMouseDown);
    }, [open]);

    if (!props.isMainChat || !channelId) return null;

    const clearLocal = () => {
        setXcordClearedChannel(channelId);
        setCleared(true);
        setStatus("Conversation masquée dans ce MP.");
        setOpen(false);
    };

    const restoreLocal = () => {
        clearXcordChannel(channelId);
        setCleared(false);
        setStatus("Conversation restaurée.");
        setOpen(false);
    };

    const deleteOwn = async () => {
        if (xcordDeleteActive) {
            setStatus("Une suppression est déjà en cours (progression en bas à droite).");
            return;
        }

        setStatus("Chargement des messages...");

        let ownMessages: any[];
        try {
            ownMessages = await fetchOwnMessages(channelId);
        } catch {
            setStatus("Impossible de charger les messages.");
            return;
        }

        if (!ownMessages.length) {
            setStatus("Aucun message de vous trouvé dans ce MP.");
            return;
        }

        if (!window.confirm(`Supprimer vos ${ownMessages.length} message(s) dans ce MP ? Cette action est irréversible.`)) {
            setStatus("");
            return;
        }

        xcordDeleteActive = true;
        try {
            showDeleteProgress(ownMessages.length);
            setXcordClearedChannel(channelId);
            setCleared(true);
            setOpen(false);
            setStatus("");

            void opsecNotify(`Suppression de ${ownMessages.length} message(s) en cours...`);

            const deleted = await deleteMessages(channelId, ownMessages, done => updateDeleteProgress(done, ownMessages.length));
            updateDeleteProgress(deleted, ownMessages.length, false);
            setStatus(`${deleted}/${ownMessages.length} message(s) supprimé(s).`);
            void opsecNotify(`${deleted}/${ownMessages.length} message(s) supprimé(s). Le reste est masqué localement.`);
        } catch (error) {
            console.error("[Vyx] Failed to delete messages", error);
            updateDeleteProgress(0, ownMessages.length, false);
            setStatus("Suppression interrompue.");
            void opsecNotify("Suppression interrompue.");
        } finally {
            xcordDeleteActive = false;
        }
    };

    const toggleMenu = () => {
        if (open) {
            setOpen(false);
            return;
        }

        const rect = wrapRef.current?.getBoundingClientRect();
        if (rect) setMenuPos({ left: rect.left, top: rect.top });
        setStatus("");
        setOpen(true);
    };

    return (
        <>
            <div className="xcord-plugin-wrap" ref={wrapRef}>
                <ChatBarButton tooltip="Outils Vyx" onClick={toggleMenu}>
                    <PluginIcon />
                </ChatBarButton>
            </div>
            {open && ReactDOM.createPortal(
                <div className="xcord-plugin-menu" ref={menuRef} style={{ left: menuPos.left, top: menuPos.top }}>
                    <div className="xcord-plugin-menu-title">Réponses prêtes</div>
                    <div className="xcord-plugin-menu-replies">
                        {replies.map(reply => (
                            <button key={reply.id} type="button" title={reply.text} onClick={() => { setOpen(false); insertQuickReply(reply); }}>
                                {reply.title}
                            </button>
                        ))}
                    </div>
                    <button type="button" className="xcord-plugin-menu-muted" onClick={() => { setOpen(false); openXcordPage("tools"); }}>
                        {replies.length ? "Gérer les réponses" : "Ajouter une réponse"}
                    </button>

                    {isDm && <>
                        <div className="xcord-plugin-menu-title">Cette conversation</div>
                        <button type="button" onClick={cleared ? restoreLocal : clearLocal}>
                            {cleared ? "Restaurer la conversation" : "Vider la conversation (juste pour toi)"}
                        </button>
                        <button type="button" className="xcord-plugin-menu-danger" onClick={() => void deleteOwn()}>
                            Supprimer mes messages
                        </button>
                    </>}

                    <div className="xcord-plugin-menu-title">Vyx</div>
                    {XCORD_QUICK_PLUGINS.map(({ name, label }) => {
                        const enabled = isPluginEnabled(name);
                        return (
                            <button
                                key={name}
                                type="button"
                                className="xcord-plugin-menu-toggle"
                                aria-pressed={enabled}
                                onClick={() => {
                                    setPluginEnabled(name, !enabled);
                                    setStatus(`${label} ${enabled ? "désactivé" : "activé"}.`);
                                }}
                            >
                                <span>{label}</span>
                                <span className="xcord-plugin-menu-check" aria-hidden="true">
                                    {enabled ? "✓" : ""}
                                </span>
                            </button>
                        );
                    })}
                    {isPluginEnabled("CommandPalette") && (
                        <button type="button" className="xcord-plugin-menu-toggle" onClick={() => { setOpen(false); openPalette(); }}>
                            <span>Toutes les commandes</span>
                            <span className="xcord-plugin-menu-key">Ctrl+Maj+P</span>
                        </button>
                    )}
                    {status && <div className="xcord-plugin-menu-status">{status}</div>}
                </div>,
                document.body
            )}
        </>
    );
}

const XCORD_QUICK_PLUGINS = [
    { name: "PlatformIndicator", label: "Appareil utilisé" }
];

addChatBarButton("xCordPluginTools", XCordPluginButton, PluginIcon);

function TrailingWrapper({ children }: React.PropsWithChildren) {
    return (
        <>
            {children}
            <ErrorBoundary key="xcord-news" noop>
                <NewsButton />
            </ErrorBoundary>
            <ErrorBoundary key="xcord-widgets" noop>
                <WidgetsButton Button={HeaderBarIcon} />
            </ErrorBoundary>
            <ErrorBoundary key="xcord-inbox" noop>
                <InboxButton />
            </ErrorBoundary>
        </>
    );
}

let LayoutTypes = {
    SECTION: 1,
    SIDEBAR_ITEM: 2,
    PANEL: 3,
    CATEGORY: 5,
    CUSTOM: 19
};
waitFor(["SECTION", "SIDEBAR_ITEM", "PANEL", "CUSTOM"], v => LayoutTypes = v);

interface SettingsLayoutNode {
    type: number;
    key?: string;
    useLabel?(): string;
    useTitle?(): string;
    buildLayout?(): SettingsLayoutNode[];
    icon?(): React.ReactNode;
    render?(): React.ReactNode;
    Component?: React.ComponentType<any>;
    useSearchTerms?(): string[];
}

interface SettingsLayoutBuilder {
    key?: string;
    buildLayout(): SettingsLayoutNode[];
}

function buildEntry(options: {
    key: string;
    title: string;
    panelTitle?: string;
    Component: React.ComponentType<any>;
    Icon: React.ComponentType<{ width?: number; height?: number; }>;
}): SettingsLayoutNode {
    const { key, title, panelTitle = title, Component, Icon } = options;

    return {
        key,
        type: LayoutTypes.SIDEBAR_ITEM,
        useTitle: () => title,
        icon: () => <Icon width={20} height={20} />,
        buildLayout: () => [{
            key: `${key}_panel`,
            type: LayoutTypes.PANEL,
            useTitle: () => panelTitle,
            buildLayout: () => [{
                key: `${key}_category`,
                type: LayoutTypes.CATEGORY,
                buildLayout: () => [{
                    key: `${key}_custom`,
                    type: LayoutTypes.CUSTOM,
                    Component,
                    useSearchTerms: () => [title]
                }]
            }]
        }]
    };
}

function buildLayout(originalLayoutBuilder: SettingsLayoutBuilder) {
    const layout = originalLayoutBuilder.buildLayout();
    if (originalLayoutBuilder.key !== "$Root" || !Array.isArray(layout)) return layout;
    if (layout.some(section => section?.key === "vencord_section")) return layout;

    const entries = [
        buildEntry({ key: "vencord_main", title: "Accueil", Component: XCordTab, Icon: XCordLogo }),
        buildEntry({ key: "vencord_plugins", title: "Plugins", Component: PluginsTab, Icon: PluginIcon }),
        buildEntry({ key: "vencord_themes", title: "Apparence", Component: ThemesTab, Icon: PaintbrushIcon }),
        buildEntry({ key: "vencord_tools", title: "Outils", Component: ToolsTab, Icon: NotesIcon }),
        buildEntry({ key: "vencord_backup", title: "Sauvegarde", Component: BackupAndRestoreTab, Icon: BackupRestoreIcon }),
        buildEntry({ key: "vencord_update", title: "Maintenance", Component: MaintenanceTab, Icon: UpdaterIcon })
    ].filter(isTruthy);

    const section: SettingsLayoutNode = {
        key: "vencord_section",
        type: LayoutTypes.SECTION,
        useTitle: () => "Vyx",
        buildLayout: () => entries
    };

    const idx = layout.findIndex(node => typeof node?.key === "string" && node.key === "user_section");
    layout.splice(idx === -1 ? 2 : idx, 0, section);
    return layout;
}

function getInfoRows() {
    const rows = [`Vyx ${gitHash}`];
    const electronVersion = VencordNative.native.getVersions().electron;
    const chromiumVersion = VencordNative.native.getVersions().chrome;

    if (electronVersion) rows.push(`Electron ${electronVersion}`);
    if (chromiumVersion) rows.push(`Chromium ${chromiumVersion}`);
    return rows;
}

function getInfoString() {
    return "\n" + getInfoRows().join("\n");
}

function makeInfoElements(Component: React.ComponentType<React.PropsWithChildren<{ className?: string; }>>, className: string) {
    return getInfoRows().map((text, i) => <Component key={i} className={className}>{text}</Component>);
}

function getPendingXcordHiddenBadges() {
    const pending = userProfileSettingsStore?.getPendingChanges?.()?.pendingBadgeHiddenBadges;
    if (Array.isArray(pending)) return pending.filter(isXcordBadgeId);

    return getDiscordHiddenBadgeIds();
}

function getProfileBadges(profile: { userId?: string; }) {
    const userId = profile?.userId;
    if (!userId) return [];

    const pendingHidden = getPendingXcordHiddenBadges();
    const identityBadges = getXcordIdentityBadges(userId)
        .filter(badge => !isXcordBadgeHidden(badge.id, pendingHidden))
        .map(badge => ({
            ...badge,
            badge_id: badge.id,
            hidden: false
        }));

    return [
        ...identityBadges
    ];
}

function getDirectoryBadges(userId?: string) {
    return getXcordDirectoryBadges(userId, getPendingXcordHiddenBadges());
}

function getDirectoryBadge(badgeId: unknown, userId?: string) {
    const badge = getXcordDirectoryBadge(badgeId, userId);
    if (!badge) return undefined;
    return {
        ...badge,
        hidden: isXcordBadgeHidden(badge.badge_id, getPendingXcordHiddenBadges())
    };
}

const SHORTCUTS = new Set(["friends", "nitro-tab-group", "discord-shop", "quests"]);

/** Puts these lines of the DM list in a single one, before Discord counts the lines to compute heights. */
function groupShortcuts(children: React.ReactElement[]) {
    const isShortcut = (child: React.ReactElement) => SHORTCUTS.has(String(child.key));
    const index = children.findIndex(isShortcut);
    if (index === -1) return children;

    const lines = children.filter(child => !isShortcut(child));
    lines.splice(index, 0, <div key="xcord-shortcuts" className="xcord-shortcuts">{children.filter(isShortcut)}</div>);
    return lines;
}

const xCordCore = {
    groupShortcuts,
    AccountPanel,
    buildLayout,
    getInfoString,
    getDirectoryBadge,
    getDirectoryBadges,
    getProfileBadges,
    makeInfoElements,
    TrailingWrapper,
    analyticsTrackingStoreMaker: xcordAnalyticsTrackingStoreMaker
};
(window as any).xCordCore = xCordCore;

addCorePatch({
    find: "#{intl::COPY_VERSION}",
    replacement: [
        {
            match: /"footnote\/normal".{0,300}?(?=null!=(\i)&&(.{0,20}\i\.\i.{0,200}?,children:).{0,15}?("span"),{className:(\i\.\i),children:\["Build Override: ",\1\.id,\i\]\}\)\}\))/,
            replace: (m, _buildOverride, makeRow, component, className) =>
                `${m},$self.makeInfoElements(${component},${className}).map(e=>${makeRow}e})),`
        },
        {
            match: /copyValue:\i\.join\(" "\)/g,
            replace: "$& + $self.getInfoString()"
        }
    ]
});

addCorePatch({
    find: "#{intl::USER_PROFILE_ACCOUNT_POPOUT_BUTTON_A11Y_LABEL}",
    replacement: {
        match: /(?<=\i\.jsxs?\)\()(\i),{(?=[^}]*?userTag:\i,occluded:)/,
        replace: "$self.AccountPanel,{xcordOriginal:$1,"
    }
});

addCorePatch({
    find: ".buildLayout().map",
    replacement: {
        match: /(\i)\.buildLayout\(\)(?=\.map)/,
        replace: "$self.buildLayout($1)"
    }
});

addCorePatch({
    find: '?"BACK_FORWARD_NAVIGATION":',
    replacement: {
        match: /(trailing:.{0,50}?)\i\.Fragment,(?=\{children:\[)/,
        replace: "$1$self.TrailingWrapper,"
    }
});

addCorePatch({
    find: '"sticker")',
    replacement: {
        match: /0===(\i)\.length(?=.{0,25}?\(0,\i\.jsxs?\)\(.{0,75}?children:\1)/,
        replace: "(Vencord.Api.ChatButtons._injectButtons($1,arguments[0]),$&)"
    }
});

addCorePatch({
    find: "#{intl::GUILD_COMMUNICATION_DISABLED_ICON_TOOLTIP_BODY}",
    replacement: {
        match: /#{intl::GUILD_COMMUNICATION_DISABLED_BOTTOM_SHEET_TITLE}.+?renderPopout:.+?(?=\])/,
        replace: "$&,Vencord.Api.MessageDecorations.__addDecorationsToMessage(arguments[0])"
    }
});

addCorePatch({
    find: "#{intl::REMOVE_ATTACHMENT_BODY}",
    replacement: {
        match: /children:(\[[^\]]{0,100}?this.renderSuppressConfirmModal[^\]]{0,100}?\])/,
        replace: "children:Vencord.Api.MessageAccessories._modifyAccessories($1,this?.props)"
    }
});

addCorePatch({
    find: "#{intl::MESSAGE_UTILITIES_A11Y_LABEL}),children",
    replacement: {
        match: /(?<=\]\}\)),(.{0,40}togglePopout:.+?\}\))\]\}\):null,(?<=\((\i\.\i),\{label:.+?:null,(\i)\?\(0,\i\.jsxs?\)\(\i\.Fragment.+?message:(\i).+?)/,
        replace: (_: string, reactButton: string, component: string, showReactButton: string, message: string) =>
            `]}):null,Vencord.Api.MessagePopover._buildPopoverElements(${component},${message}),${showReactButton}?${reactButton}:null,`
    }
});

addCorePatch({
    find: "#{intl::GUILD_OWNER}),children:",
    replacement: {
        match: /children:\[(?=.{0,300},lostPermissionTooltipText:)/,
        replace: "children:[Vencord.Api.MemberListDecorators.__getDecorators(arguments[0],'guild'),"
    }
});

addCorePatch({
    find: "PrivateChannel.renderAvatar",
    replacement: {
        match: /decorators:(\i\.isSystemDM\(\)\?.+?:null)/,
        replace: "decorators:[Vencord.Api.MemberListDecorators.__getDecorators(arguments[0],'dm'),$1]"
    }
});

addCorePatch({
    find: '"dm-quick-launcher"===',
    replacement: {
        match: /(?<=let \i=)(\i\.filter\(\i=>null!=\i&&!1!==\i\))(?=,\i=\i\.length;return\{preRenderedChildren)/,
        replace: "window.xCordCore.groupShortcuts($1)"
    }
});

addCorePatch({
    find: "AnalyticsActionHandlers.handle",
    replacement: {
        match: /\(0,\i\.analyticsTrackingStoreMaker\)/,
        replace: "window.xCordCore.analyticsTrackingStoreMaker"
    }
});

addCorePatch({
    find: ".METRICS_V2",
    replacement: [
        {
            match: /this\._intervalId=/,
            replace: "this._intervalId=void 0&&"
        },
        {
            match: /(?:increment|distribution)\(\i(?:,\i)?\){/g,
            replace: "$&return;"
        }
    ]
});

addCorePatch({
    find: ".BetterDiscord||null!=",
    replacement: {
        match: /(?=let \i=window;)/,
        replace: "return false;"
    }
});

addCorePatch({
    find: 'static displayName="BadgeDirectoryStore"',
    replacement: [
        {
            match: /getBadges\(e\)\{let t=e\?\?o\.default\.getCurrentUser\(\)\?\.id;if\(null==t\)return\[\];let n=A\.get\(t\);return null!=n\?Array\.from\(n\.badges\.values\(\)\):\[\]/,
            replace: "getBadges(e){let t=e??o.default.getCurrentUser()?.id;if(null==t)return[];let n=A.get(t);return[...(null!=n?Array.from(n.badges.values()):[]),...window.xCordCore.getDirectoryBadges(t)]"
        },
        {
            match: /getBadgeById\(e,t\)\{let n=t\?\?o\.default\.getCurrentUser\(\)\?\.id;return null!=n\?A\.get\(n\)\?\.badges\.get\(e\):void 0/,
            replace: "getBadgeById(e,t){let n=t??o.default.getCurrentUser()?.id;return(null!=n?A.get(n)?.badges.get(e):void 0)??window.xCordCore.getDirectoryBadge(e,n)"
        }
    ]
});

addCorePatch({
    find: "UserProfileBadgeListRows",
    replacement: {
        match: /(UserProfileBadgeListRows"[\s\S]{0,300}?)(\i)=\(0,(\i)\.A\)\(n,(\i)\)/,
        replace: "$1$2=[...(0,$3.A)(n,$4),...window.xCordCore.getProfileBadges(n)]"
    }
});
