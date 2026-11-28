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
import { applyXcordAutoMarker, applyXcordRpc, getXcordDirectoryBadge, getXcordDirectoryBadges, getXcordIdentityBadges, isXcordBadgeHidden, isXcordBadgeId, loadXcordRpc, loadXcordUserRegistry, registerXcordIdentityBadges, setXcordHiddenBadgeIds } from "@api/XcordRpc";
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

async function applyAutoMarkerWithRetry() {
    for (let attempt = 0; attempt < 5; attempt++) {
        try {
            await applyXcordAutoMarker();
            return;
        } catch (error) {
            if (attempt === 4) {
                noTrackLogger.error("Marqueur auto xCord impossible", error);
                return;
            }
            await new Promise(resolve => setTimeout(resolve, 2000));
        }
    }
}

void loadXcordRpc().then(() => {
    void applyAutoMarkerWithRetry();
    if (Settings.xcordRpcEnabled) {
        void applyXcordRpc(true, Settings.xcordRpcText).catch(() => undefined);
    }
});

SettingsStore.addChangeListener("xcordRpcEnabled", () => {
    void applyXcordRpc(Settings.xcordRpcEnabled, Settings.xcordRpcText).catch(() => undefined);
});
SettingsStore.addChangeListener("xcordRpcText", () => {
    if (Settings.xcordRpcEnabled) {
        void applyXcordRpc(true, Settings.xcordRpcText).catch(() => undefined);
    }
});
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
            <path fill="currentColor" d="M5.8 4.8h3.6L12 8.7l2.6-3.9h3.6l-4.8 6.7 4.9 7.7h-3.6L12 14.3 8.7 19.1H5.1l4.9-7.7L5.8 4.8Z" />
            <path fill="currentColor" d="M17.2 16.6h5v5l-5-5Z" />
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

const XcordPlatformIcons = {
    desktop: XcordPlatformIcon("M4 2.5c-1.103 0-2 .897-2 2v11c0 1.104.897 2 2 2h7v2H7v2h10v-2h-4v-2h7c1.103 0 2-.896 2-2v-11c0-1.103-.897-2-2-2H4Zm16 2v9H4v-9h16Z"),
    web: XcordPlatformIcon("M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2Zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93Zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39Z"),
    mobile: XcordPlatformIcon("M 187 0 L 813 0 C 916.277 0 1000 83.723 1000 187 L 1000 1313 C 1000 1416.277 916.277 1500 813 1500 L 187 1500 C 83.723 1500 0 1416.277 0 1313 L 0 187 C 0 83.723 83.723 0 187 0 Z M 125 1000 L 875 1000 L 875 250 L 125 250 Z M 500 1125 C 430.964 1125 375 1180.964 375 1250 C 375 1319.036 430.964 1375 500 1375 C 569.036 1375 625 1319.036 625 1250 C 625 1180.964 569.036 1125 500 1125 Z", { viewBox: "0 0 1000 1500", height: 17, width: 17 }),
    embedded: XcordPlatformIcon("M3.06 20.4q-1.53 0-2.37-1.065T.06 16.74l1.26-9q.27-1.8 1.605-2.97T6.06 3.6h11.88q1.8 0 3.135 1.17t1.605 2.97l1.26 9q.21 1.53-.63 2.595T20.94 20.4q-.63 0-1.17-.225T18.78 19.5l-2.7-2.7H7.92l-2.7 2.7q-.45.45-.99.675t-1.17.225Zm14.94-7.2q.51 0 .855-.345T19.2 12q0-.51-.345-.855T18 10.8q-.51 0-.855.345T16.8 12q0 .51.345 .855T18 13.2Zm-2.4-3.6q.51 0 .855-.345T16.8 8.4q0-.51-.345-.855T15.6 7.2q-.51 0-.855.345T14.4 8.4q0 .51.345 .855T15.6 9.6ZM6.9 13.2h1.8v-2.1h2.1v-1.8h-2.1v-2.1h-1.8v2.1h-2.1v1.8h2.1v2.1Z", { height: 20, width: 20 }),
    vr: XcordPlatformIcon("M8.46 8.64a1 1 0 0 1 1 1c0 .44-.3.8-.72.92l-.11.07c-.08.06-.2.19-.2.41a.99.99 0 0 1-.98.86h-.06a1 1 0 0 1-.94-1.05l.02-.32c.05-1.06.92-1.9 1.99-1.9ZM15.55 5a5.5 5.5 0 0 1 5.15 3.67h.3a2 2 0 0 1 2 2v3.18a2 2 0 0 1-2 1.99h-.2A4.54 4.54 0 0 1 16.55 19a4.45 4.45 0 0 1-3.6-1.83 1.2 1.2 0 0 0-1.9 0 4.44 4.44 0 0 1-3.9 1.82 4.54 4.54 0 0 1-3.94-3.15H3a2 2 0 0 1-2-2v-3.18c0-1.1.9-1.99 2-1.99h.3A5.5 5.5 0 0 1 8.46 5h7.09Zm-7.1 2C6.6 7 5.06 8.5 4.97 10.41l-.02.66v3.18c0 1.43 1.05 2.66 2.34 2.74.85.06 1.63-.32 2.14-1.01a3.2 3.2 0 0 1 2.57-1.3c1 0 1.97.48 2.57 1.3.5.69 1.3 1.08 2.14 1.01 1.3-.08 2.34-1.31 2.34-2.74l-.02-3.84a3.54 3.54 0 0 0-3.49-3.43H8.45Z", { viewBox: "0 4 24 16", height: 20, width: 20 })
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

addMemberListDecorator("xcord-last-seen", ({ user }) =>
    user?.bot ? null : <MemberLastSeenLabel userId={user.id} />
);
addMessageDecoration("xcord-last-seen", props => {
    const author = props.message?.author as User | undefined;
    if (!author || author.bot) return null;
    return <MemberLastSeenLabel userId={author.id} compact />;
});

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
    const settings = useSettings(["xcordPlatformIndicator"]);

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
                            settings.xcordPlatformIndicator = !settings.xcordPlatformIndicator;
                            setStatus("Rechargement...");
                            setTimeout(() => location.reload(), 250);
                        }}
                    >
                        <span>Indicateur de plateforme</span>
                        <span className="xcord-plugin-menu-check" aria-hidden="true">
                            {settings.xcordPlatformIndicator ? "✓" : ""}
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
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' width='16' height='16'><defs><linearGradient id='a' x1='2' y1='2' x2='14' y2='14' gradientUnits='userSpaceOnUse'><stop stop-color='#8B5CF6'/><stop offset='1' stop-color='#5865F2'/></linearGradient></defs><circle cx='8' cy='8' r='7' fill='#232428'/><circle cx='8' cy='8' r='6.25' fill='none' stroke='url(#a)' stroke-width='1.5'/><path d='M8 4.2v4.05l2.55 1.5' fill='none' stroke='#F2F3F5' stroke-width='1.35' stroke-linecap='round' stroke-linejoin='round'/><circle cx='8' cy='8' r='0.85' fill='#F2F3F5'/></svg>"
);

function getMemberLastSeenBadges(profile: { userId?: string; }) {
    const userId = profile?.userId;
    if (!userId) return [];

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
