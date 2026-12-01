/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addProfileBadge, BadgePosition, type BadgeUserArgs, type ProfileBadge, removeProfileBadge } from "@api/Badges";
import { addChatBarButton, ChatBarButton } from "@api/ChatButtons";
import { recordConnection } from "@api/LastConnection";
import { flushMemberLastSeen, formatMemberLastSeen, loadMemberLastSeen, observeGuildPresences, observePresencesReplace,observePresenceUpdates, startMemberLastSeenDetector } from "@api/MemberLastSeen";
import { addMemberListDecorator, removeMemberListDecorator } from "@api/MemberListDecorators";
import { addMessageDecoration, removeMessageDecoration } from "@api/MessageDecorations";
import { showNotification } from "@api/Notifications";
import { Settings, SettingsStore, useSettings } from "@api/Settings";
import { getXcordDirectoryBadge, getXcordDirectoryBadges, getXcordIdentityBadges, isXcordBadgeHidden, isXcordBadgeId, loadXcordRpc, loadXcordUserRegistry, registerXcordIdentityBadges, setXcordHiddenBadgeIds, syncXcordStatus } from "@api/XcordRpc";
import ErrorBoundary from "@components/ErrorBoundary";
import { PaintbrushIcon, UpdaterIcon } from "@components/Icons";
import { ThemesTab, UpdateTab, XCordTab } from "@components/settings/tabs";
import BotManagerDashboard from "@components/xcord/BotManager";
import InboxDashboard from "@components/xcord/Inbox";
import { MemberLastSeenLabel } from "@components/xcord/MemberLastSeen";
import { XCordLogo } from "@components/XCordLogo";
import { isDangerousFileName, isSuspiciousUrl, isTrackerUrl, redactSensitive, sanitizePastedText } from "@shared/opsec";
import { isTruthy } from "@utils/guards";
import { Logger } from "@utils/Logger";
import { canonicalizeFind, canonicalizeReplacement } from "@utils/patches";
import type { ClientStatusMap, DiscordPlatform, OnlineStatus, User } from "@vencord/discord-types";
import type { WebpackRequire } from "@vencord/discord-types/webpack";
import { filters, findComponentByCodeLazy, findModuleId, findStoreLazy, mapMangledModuleLazy, waitFor, wreq } from "@webpack";
import { AuthenticationStore, Flux, PresenceStore, React, ReactDOM, RestAPI, Tooltip, useEffect, useRef, UserStore, useState, useStateFromStores } from "@webpack/common";

import gitHash from "~git-hash";

import { waitForStore } from "./webpack/common/internal";
import { patches } from "./webpack/patchWebpack";

function addCorePatch(patch: any) {
    canonicalizeFind(patch);
    const replacement = Array.isArray(patch.replacement) ? patch.replacement : [patch.replacement];
    for (const r of replacement) canonicalizeReplacement(r, "window.xCordCore");
    patches.push({ ...patch, replacement, plugin: "xCordCore" });
}

const noTrackLogger = new Logger("xCord:NoTrack", "#666666");
let xcordFluxDispatcher: any;
let badgeCustomizationStore: any;

waitFor(["dispatch", "subscribe"], dispatcher => {
    xcordFluxDispatcher = dispatcher;
    dispatcher.subscribe("TRACK", (event: any) => event?.resolve?.());
    dispatcher.subscribe("PRESENCE_UPDATES", (event: any) => observePresenceUpdates(event));
    dispatcher.subscribe("PRESENCES_REPLACE", (event: any) => observePresencesReplace(event));
    dispatcher.subscribe("GUILD_CREATE", (event: any) => observeGuildPresences(event));
    dispatcher.subscribe("USER_PROFILE_SETTINGS_SET_PENDING_CHANGES", (event: any) => {
        const pending = event?.pendingBadgeHiddenBadges;
        if (!Array.isArray(pending)) return;

        void setXcordHiddenBadgeIds(pending.filter(isXcordBadgeId));
    });
});

void recordConnection();
void loadMemberLastSeen().then(startMemberLastSeenDetector);
void loadXcordUserRegistry();
registerXcordIdentityBadges();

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
                noTrackLogger.error("Statut xCord non appliqué", error);
                return;
            }
            await new Promise(resolve => setTimeout(resolve, 2000));
        }
    }
}

void loadXcordRpc().then(() => void syncStatusWithRetry());

for (const key of ["xcordRpcEnabled", "xcordRpcText", "xcordUserBadge"] as const) {
    SettingsStore.addChangeListener(key, () => void syncXcordStatus());
}
window.addEventListener("beforeunload", () => void flushMemberLastSeen());

function xcordAnalyticsTrackingStoreMaker() {
    class AnalyticsTrackingStoreStub extends Flux.Store {
        static displayName = "AnalyticsTrackingStore";

        requestDrain() { }

        async submitEventsImmediately(): Promise<never> {
            const body = { message: "Analytics tracking is disabled by xCord", code: 0 };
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

            const srcRequest = new XMLHttpRequest();
            srcRequest.open("GET", assetPath, false);
            srcRequest.send();
            if (!srcRequest.responseText.includes(".DiscordSentry=")) return;

            noTrackLogger.info("Sentry désactivé");
            Reflect.deleteProperty(Function.prototype, "d");
            Reflect.deleteProperty(window, "DiscordSentry");
            throw new Error("Sentry disabled by xCord");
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
        if (isTrackerUrl(url)) return Promise.reject(new TypeError("Bloqué par xCord:NoTrack"));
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

function WebIcon() {
    return (
        <svg width={18} height={18} viewBox="0 0 24 24" fill="none" className="xcord-web-icon">
            <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.8" />
            <path d="M3 12h18M12 3c2.6 2.5 3.9 5.5 3.9 9s-1.3 6.5-3.9 9c-2.6-2.5-3.9-5.5-3.9-9S9.4 5.5 12 3Z" stroke="currentColor" strokeWidth="1.8" />
        </svg>
    );
}

function WebButton() {
    return (
        <HeaderBarIcon
            className="xcord-web-btn"
            onClick={() => void VencordNative.native.openDiscordWeb()}
            tooltip="xCord Web Browser"
            icon={() => <WebIcon />}
        />
    );
}

function InboxIcon() {
    return (
        <svg width={18} height={18} viewBox="0 0 24 24" fill="none" className="xcord-inbox-icon" aria-hidden="true">
            <path
                d="M3.5 5.8h17v12.4h-17zM3.5 14.2h4.2l1.5 2.4h5.6l1.5-2.4h4.2"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
            />
            <path d="M8.2 5.8 12 11l3.8-5.2" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        </svg>
    );
}

function InboxButton() {
    const [open, setOpen] = useState(false);
    return (
        <>
            <HeaderBarIcon
                className="xcord-inbox-btn"
                onClick={() => setOpen(true)}
                tooltip="Inbox xCord"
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

function BotManagerIcon() {
    return (
        <svg width={18} height={18} viewBox="0 0 24 24" fill="none" className="xcord-bot-icon" aria-hidden="true">
            <rect x="3.6" y="8" width="16.8" height="11.4" rx="3.2" stroke="currentColor" strokeWidth="1.8" />
            <path d="M12 4.8V8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            <circle cx="12" cy="3.5" r="1.3" stroke="currentColor" strokeWidth="1.8" />
            <path d="M9 12.4v1.8M15 12.4v1.8" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
    );
}

function BotManagerButton() {
    const [open, setOpen] = useState(false);
    return (
        <>
            <HeaderBarIcon
                className="xcord-bot-btn"
                onClick={() => setOpen(true)}
                tooltip="Bot Manager"
                icon={() => <BotManagerIcon />}
            />
            {open && (
                <ErrorBoundary noop>
                    <BotManagerDashboard onClose={() => setOpen(false)} />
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

interface XcordSession {
    sessionId: string;
    status: string;
    active: boolean;
    clientInfo: {
        version: number;
        os: string;
        client: string;
    };
}

const XcordSessionsStore = findStoreLazy("SessionsStore") as {
    getSessions(): Record<string, XcordSession>;
};
const { useStatusFillColor } = mapMangledModuleLazy([".5625*", "translate"], {
    useStatusFillColor: filters.byCode(".hex")
});

function XcordPlatformIcon(path: string, opts?: { viewBox?: string; width?: number; height?: number; }) {
    return ({ color, tooltip, small }: { color: string; tooltip: string; small: boolean; }) => (
        <Tooltip text={tooltip}>
            {tooltipProps => (
                <svg
                    {...tooltipProps}
                    height={(opts?.height ?? 20) - (small ? 3 : 0)}
                    width={(opts?.width ?? 20) - (small ? 3 : 0)}
                    viewBox={opts?.viewBox ?? "0 0 24 24"}
                    fill={color}
                >
                    <path d={path} />
                </svg>
            )}
        </Tooltip>
    );
}

// Same behaviour as Vencord's platform indicator; only the glyphs are xCord's own.
// All five are drawn on the same 24x24 grid with solid shapes so they sit level with each other.
const XcordPlatformIcons = {
    desktop: XcordPlatformIcon("M4 4.5h16a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-6.2v1.5h2.7a.9.9 0 0 1 0 1.8H7.5a.9.9 0 0 1 0-1.8h2.7V16.5H4A1.5 1.5 0 0 1 2.5 15V6A1.5 1.5 0 0 1 4 4.5Zm.3 2v8.2h15.4V6.5H4.3Z"),
    web: XcordPlatformIcon("M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19Zm5.9 6.3h-2.5a14.4 14.4 0 0 0-1.3-3.9 7.8 7.8 0 0 1 3.8 3.9ZM12 4.4c.7.9 1.3 2.4 1.6 4.4h-3.2c.3-2 .9-3.5 1.6-4.4ZM4.4 12c0-.6.1-1.1.2-1.6h2.9a17.6 17.6 0 0 0 0 3.2H4.6c-.1-.5-.2-1-.2-1.6Zm1.7 3.4h2.5c.3 1.5.7 2.8 1.3 3.9a7.8 7.8 0 0 1-3.8-3.9Zm2.5-6.6H6.1a7.8 7.8 0 0 1 3.8-3.9 14.4 14.4 0 0 0-1.3 3.9ZM12 19.6c-.7-.9-1.3-2.4-1.6-4.4h3.2c-.3 2-.9 3.5-1.6 4.4Zm1.9-6.2h-3.8a15.6 15.6 0 0 1 0-2.8h3.8a15.6 15.6 0 0 1 0 2.8Zm.2 5.9c.6-1.1 1-2.4 1.3-3.9h2.5a7.8 7.8 0 0 1-3.8 3.9Zm2.4-5.7a17.6 17.6 0 0 0 0-3.2h2.9a7.7 7.7 0 0 1 0 3.2h-2.9Z"),
    mobile: XcordPlatformIcon("M8 2.5h8A2.5 2.5 0 0 1 18.5 5v14a2.5 2.5 0 0 1-2.5 2.5H8A2.5 2.5 0 0 1 5.5 19V5A2.5 2.5 0 0 1 8 2.5Zm-.7 3v11.2h9.4V5.5H7.3ZM12 17.9a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6Z", { height: 18, width: 18 }),
    embedded: XcordPlatformIcon("M7.6 6h8.8a4.6 4.6 0 0 1 4.5 3.7l1 5a2.6 2.6 0 0 1-4.5 2.2l-1.7-1.9H8.3l-1.7 1.9a2.6 2.6 0 0 1-4.5-2.2l1-5A4.6 4.6 0 0 1 7.6 6Zm-.4 2.8v1.8H5.4v1.7h1.8v1.8h1.7v-1.8h1.8v-1.7H8.9V8.8H7.2Zm8.3.6a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Zm2.4 2.6a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Z"),
    vr: XcordPlatformIcon("M4.5 6h15A2.5 2.5 0 0 1 22 8.5v5a2.5 2.5 0 0 1-2.5 2.5h-3.1a2 2 0 0 1-1.6-.8l-1-1.3a2.2 2.2 0 0 0-3.6 0l-1 1.3a2 2 0 0 1-1.6.8H4.5A2.5 2.5 0 0 1 2 13.5v-5A2.5 2.5 0 0 1 4.5 6Zm2.2 3.4a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm10.6 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z")
} satisfies Record<DiscordPlatform, any>;

const XcordPlatformNames: Partial<Record<DiscordPlatform, string>> = {
    desktop: "Ordinateur",
    web: "Navigateur",
    mobile: "Mobile",
    embedded: "Console ou jeu",
    vr: "VR"
};

function getXcordPlatformTooltip(platform: DiscordPlatform) {
    return XcordPlatformNames[platform] ?? platform.charAt(0).toUpperCase() + platform.slice(1);
}

const XcordPlatformIconView = ({ platform, status, small }: { platform: DiscordPlatform; status: OnlineStatus; small: boolean; }) => {
    const Icon = XcordPlatformIcons[platform] ?? XcordPlatformIcons.desktop;
    return <Icon color={useStatusFillColor(status)} tooltip={getXcordPlatformTooltip(platform)} small={small} />;
};

function getXcordOwnStatus() {
    const sessions = XcordSessionsStore.getSessions();
    if (typeof sessions !== "object") return null;

    const sortedSessions = Object.values(sessions).sort(({ status: a }, { status: b }) => {
        if (a === b) return 0;
        if (a === "online") return 1;
        if (b === "online") return -1;
        if (a === "idle") return 1;
        if (b === "idle") return -1;
        return 0;
    });

    return sortedSessions.reduce((acc, curr) => {
        if (curr.clientInfo.client !== "unknown") acc[curr.clientInfo.client] = curr.status;
        return acc;
    }, {} as ClientStatusMap);
}

const xcordPlatformBadge: ProfileBadge = {
    id: "xcord-platform-indicator-wrapper",
    getBadges: ({ userId }: BadgeUserArgs) => {
        const user = UserStore.getUser(userId);
        if (!user || user.bot) return [];

        const status = user.id === AuthenticationStore.getId()
            ? getXcordOwnStatus()
            : PresenceStore.getClientStatus(user.id);
        if (!status) return [];

        return Object.entries(status).map(([platform, status]) => ({
            key: `xcord-platform-indicator-${platform}`,
            id: `xcord-platform-indicator-${platform}`,
            component: () => (
                <span className="xcord-platform-indicator">
                    <XcordPlatformIconView platform={platform as DiscordPlatform} status={status as OnlineStatus} small={false} />
                </span>
            )
        }));
    },
    position: BadgePosition.START
};

function XcordPlatformIndicators({ statusMap, small }: { statusMap: ClientStatusMap; small: boolean; }) {
    const icons = Object.entries(statusMap).map(([platform, status]) => (
        <XcordPlatformIconView
            key={platform}
            platform={platform as DiscordPlatform}
            status={status as OnlineStatus}
            small={small}
        />
    ));

    if (!icons.length) return null;
    return <span className="xcord-platform-indicator">{icons}</span>;
}

function renderXcordPlatformIndicators(user: User | null | undefined, small: boolean) {
    if (!user || user.bot) return null;
    if (user.id === AuthenticationStore.getId()) return <XcordCurrentPlatformIndicators small={small} />;
    return <XcordOtherPlatformIndicators user={user} small={small} />;
}

function XcordCurrentPlatformIndicators({ small }: { small: boolean; }) {
    const statusMap = useStateFromStores([XcordSessionsStore], getXcordOwnStatus);
    return statusMap ? <XcordPlatformIndicators statusMap={statusMap} small={small} /> : null;
}

function XcordOtherPlatformIndicators({ user, small }: { user: User; small: boolean; }) {
    const statusMap = useStateFromStores([PresenceStore], () => PresenceStore.getClientStatus(user.id));
    return statusMap ? <XcordPlatformIndicators statusMap={statusMap} small={small} /> : null;
}

let xcordPlatformIndicatorsActive = false;

function applyXcordPlatformIndicators(enabled: boolean) {
    if (enabled === xcordPlatformIndicatorsActive) return;
    xcordPlatformIndicatorsActive = enabled;

    if (enabled) {
        addMemberListDecorator("xcord-platform-indicator", ({ user }) => renderXcordPlatformIndicators(user, true));
        addMessageDecoration("xcord-platform-indicator", props => renderXcordPlatformIndicators(props.message?.author as User | undefined, false));
        addProfileBadge(xcordPlatformBadge);
    } else {
        removeMemberListDecorator("xcord-platform-indicator");
        removeMessageDecoration("xcord-platform-indicator");
        removeProfileBadge(xcordPlatformBadge);
    }
}

applyXcordPlatformIndicators(Settings.xcordPlatformIndicator !== false);
SettingsStore.addChangeListener("xcordPlatformIndicator", () => applyXcordPlatformIndicators(Settings.xcordPlatformIndicator !== false));

let xcordLastSeenListActive = false;
let xcordLastSeenMessagesActive = false;

function applyXcordLastSeen() {
    const inList = Settings.xcordLastSeen !== false;
    const inMessages = inList && Settings.xcordLastSeenMessages === true;

    if (inList !== xcordLastSeenListActive) {
        xcordLastSeenListActive = inList;
        if (inList) {
            addMemberListDecorator("xcord-last-seen", ({ user }) =>
                user?.bot ? null : <MemberLastSeenLabel userId={user.id} />
            );
        } else {
            removeMemberListDecorator("xcord-last-seen");
        }
    }

    if (inMessages !== xcordLastSeenMessagesActive) {
        xcordLastSeenMessagesActive = inMessages;
        if (inMessages) {
            addMessageDecoration("xcord-last-seen", props => {
                const author = props.message?.author as User | undefined;
                if (!author || author.bot) return null;
                return <MemberLastSeenLabel userId={author.id} compact />;
            });
        } else {
            removeMessageDecoration("xcord-last-seen");
        }
    }
}

applyXcordLastSeen();
SettingsStore.addChangeListener("xcordLastSeen", applyXcordLastSeen);
SettingsStore.addChangeListener("xcordLastSeenMessages", applyXcordLastSeen);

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
    title.textContent = "Suppression xCord...";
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

    if (title) title.textContent = active ? "Suppression xCord..." : "Suppression terminée";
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
        title: "xCord OpSec",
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
    const settings = useSettings(["xcordPlatformIndicator", "xcordLastSeen"]);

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

    if (!props.isMainChat || !isDm || !channelId) return null;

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
            console.error("[xCord] Failed to delete messages", error);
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
                <ChatBarButton tooltip="Outils xCord" onClick={toggleMenu}>
                    <PluginIcon />
                </ChatBarButton>
            </div>
            {open && ReactDOM.createPortal(
                <div className="xcord-plugin-menu" ref={menuRef} style={{ left: menuPos.left, top: menuPos.top }}>
                    <div className="xcord-plugin-menu-title">Outils xCord</div>
                    <button
                        type="button"
                        className="xcord-plugin-menu-toggle"
                        aria-pressed={settings.xcordPlatformIndicator}
                        onClick={() => {
                            // applyXcordPlatformIndicators reacts to the setting, so no reload is needed
                            settings.xcordPlatformIndicator = !settings.xcordPlatformIndicator;
                            setStatus(settings.xcordPlatformIndicator ? "Indicateur activé." : "Indicateur désactivé.");
                        }}
                    >
                        <span>Indicateur de plateforme</span>
                        <span className="xcord-plugin-menu-check" aria-hidden="true">
                            {settings.xcordPlatformIndicator ? "✓" : ""}
                        </span>
                    </button>
                    <button
                        type="button"
                        className="xcord-plugin-menu-toggle"
                        aria-pressed={settings.xcordLastSeen}
                        onClick={() => {
                            settings.xcordLastSeen = !settings.xcordLastSeen;
                            setStatus(settings.xcordLastSeen ? "Inactivité affichée." : "Inactivité masquée.");
                        }}
                    >
                        <span>Durée d'inactivité</span>
                        <span className="xcord-plugin-menu-check" aria-hidden="true">
                            {settings.xcordLastSeen ? "✓" : ""}
                        </span>
                    </button>
                    <button type="button" onClick={cleared ? restoreLocal : clearLocal}>
                        {cleared ? "Restaurer la conversation" : "Clear la conversation (local)"}
                    </button>
                    <button type="button" onClick={() => void deleteOwn()}>
                        Supprimer mes messages
                    </button>
                    {status && <div className="xcord-plugin-menu-status">{status}</div>}
                </div>,
                document.body
            )}
        </>
    );
}

addChatBarButton("xCordPluginTools", XCordPluginButton, PluginIcon);

function TrailingWrapper({ children }: React.PropsWithChildren) {
    return (
        <>
            {children}
            <ErrorBoundary key="xcord-web" noop>
                <WebButton />
            </ErrorBoundary>
            <ErrorBoundary key="xcord-inbox" noop>
                <InboxButton />
            </ErrorBoundary>
            <ErrorBoundary key="xcord-bot-manager" noop>
                <BotManagerButton />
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
        buildEntry({ key: "vencord_main", title: "xCord", Component: XCordTab, Icon: XCordLogo }),
        buildEntry({ key: "vencord_update", title: "Update", Component: UpdateTab, Icon: UpdaterIcon }),
        buildEntry({ key: "vencord_themes", title: "Appearance", Component: ThemesTab, Icon: PaintbrushIcon })
    ].filter(isTruthy);

    const section: SettingsLayoutNode = {
        key: "vencord_section",
        type: LayoutTypes.SECTION,
        useTitle: () => "xCord Settings",
        buildLayout: () => entries
    };

    const idx = layout.findIndex(node => typeof node?.key === "string" && node.key === "user_section");
    layout.splice(idx === -1 ? 2 : idx, 0, section);
    return layout;
}

function getInfoRows() {
    const rows = [`xCord ${gitHash}`];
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

const LAST_SEEN_ICON = "data:image/svg+xml;utf8," + encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' width='24' height='24'>"
    + "<path d='M8 3h8a5 5 0 0 1 5 5v13H8a5 5 0 0 1-5-5V8a5 5 0 0 1 5-5Z' fill='#4E5058'/>"
    + "<circle cx='12' cy='12' r='5' fill='none' stroke='#fff' stroke-width='1.8'/>"
    + "<path d='M12 8.8V12l2.2 1.4' fill='none' stroke='#fff' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'/>"
    + "</svg>"
);

function getMemberLastSeenBadges(profile: { userId?: string; }) {
    const userId = profile?.userId;
    if (!userId || Settings.xcordLastSeen === false) return [];

    const status = PresenceStore.getStatus(userId);
    const label = formatMemberLastSeen(userId, status);
    if (!label) return [];

    return [{
        id: "xcord-member-last-seen",
        description: label,
        iconSrc: LAST_SEEN_ICON,
        position: BadgePosition.START
    }];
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
        ...identityBadges,
        ...getMemberLastSeenBadges(profile)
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

const xCordCore = {
    buildLayout,
    getInfoString,
    getDirectoryBadge,
    getDirectoryBadges,
    getMemberLastSeenBadges,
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
