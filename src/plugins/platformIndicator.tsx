/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addProfileBadge, BadgePosition, type BadgeUserArgs, type ProfileBadge, removeProfileBadge } from "@api/Badges";
import { addMemberListDecorator, removeMemberListDecorator } from "@api/MemberListDecorators";
import { addMessageDecoration, removeMessageDecoration } from "@api/MessageDecorations";
import type { ClientStatusMap, DiscordPlatform, OnlineStatus, User } from "@vencord/discord-types";
import { filters, findStoreLazy, mapMangledModuleLazy } from "@webpack";
import { AuthenticationStore, PresenceStore, React, Tooltip, UserStore,useStateFromStores } from "@webpack/common";

import { definePlugin } from "./types";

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

const SessionsStore = findStoreLazy("SessionsStore") as {
    getSessions(): Record<string, XcordSession>;
};

const { useStatusFillColor } = mapMangledModuleLazy([".5625*", "translate"], {
    useStatusFillColor: filters.byCode(".hex")
});

function PlatformIcon(path: string, opts?: { viewBox?: string; width?: number; height?: number; }) {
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

// All five sit on the same 24x24 grid with solid shapes so they line up with each other.
const PlatformIcons = {
    desktop: PlatformIcon("M4 4.5h16a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-6.2v1.5h2.7a.9.9 0 0 1 0 1.8H7.5a.9.9 0 0 1 0-1.8h2.7V16.5H4A1.5 1.5 0 0 1 2.5 15V6A1.5 1.5 0 0 1 4 4.5Zm.3 2v8.2h15.4V6.5H4.3Z"),
    web: PlatformIcon("M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19Zm5.9 6.3h-2.5a14.4 14.4 0 0 0-1.3-3.9 7.8 7.8 0 0 1 3.8 3.9ZM12 4.4c.7.9 1.3 2.4 1.6 4.4h-3.2c.3-2 .9-3.5 1.6-4.4ZM4.4 12c0-.6.1-1.1.2-1.6h2.9a17.6 17.6 0 0 0 0 3.2H4.6c-.1-.5-.2-1-.2-1.6Zm1.7 3.4h2.5c.3 1.5.7 2.8 1.3 3.9a7.8 7.8 0 0 1-3.8-3.9Zm2.5-6.6H6.1a7.8 7.8 0 0 1 3.8-3.9 14.4 14.4 0 0 0-1.3 3.9ZM12 19.6c-.7-.9-1.3-2.4-1.6-4.4h3.2c-.3 2-.9 3.5-1.6 4.4Zm1.9-6.2h-3.8a15.6 15.6 0 0 1 0-2.8h3.8a15.6 15.6 0 0 1 0 2.8Zm.2 5.9c.6-1.1 1-2.4 1.3-3.9h2.5a7.8 7.8 0 0 1-3.8 3.9Zm2.4-5.7a17.6 17.6 0 0 0 0-3.2h2.9a7.7 7.7 0 0 1 0 3.2h-2.9Z"),
    mobile: PlatformIcon("M8 2.5h8A2.5 2.5 0 0 1 18.5 5v14a2.5 2.5 0 0 1-2.5 2.5H8A2.5 2.5 0 0 1 5.5 19V5A2.5 2.5 0 0 1 8 2.5Zm-.7 3v11.2h9.4V5.5H7.3ZM12 17.9a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6Z", { height: 18, width: 18 }),
    embedded: PlatformIcon("M7.6 6h8.8a4.6 4.6 0 0 1 4.5 3.7l1 5a2.6 2.6 0 0 1-4.5 2.2l-1.7-1.9H8.3l-1.7 1.9a2.6 2.6 0 0 1-4.5-2.2l1-5A4.6 4.6 0 0 1 7.6 6Zm-.4 2.8v1.8H5.4v1.7h1.8v1.8h1.7v-1.8h1.8v-1.7H8.9V8.8H7.2Zm8.3.6a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Zm2.4 2.6a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 0 0 0-2.4Z"),
    vr: PlatformIcon("M4.5 6h15A2.5 2.5 0 0 1 22 8.5v5a2.5 2.5 0 0 1-2.5 2.5h-3.1a2 2 0 0 1-1.6-.8l-1-1.3a2.2 2.2 0 0 0-3.6 0l-1 1.3a2 2 0 0 1-1.6.8H4.5A2.5 2.5 0 0 1 2 13.5v-5A2.5 2.5 0 0 1 4.5 6Zm2.2 3.4a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm10.6 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z")
} satisfies Record<DiscordPlatform, any>;

export const PlatformNames: Partial<Record<DiscordPlatform, string>> = {
    desktop: "Ordinateur",
    web: "Navigateur",
    mobile: "Mobile",
    embedded: "Console ou jeu",
    vr: "VR"
};

function tooltipFor(platform: DiscordPlatform) {
    return PlatformNames[platform] ?? platform.charAt(0).toUpperCase() + platform.slice(1);
}

const PlatformIconView = ({ platform, status, small }: { platform: DiscordPlatform; status: OnlineStatus; small: boolean; }) => {
    const Icon = PlatformIcons[platform] ?? PlatformIcons.desktop;
    return <Icon color={useStatusFillColor(status)} tooltip={tooltipFor(platform)} small={small} />;
};

function getOwnStatus() {
    const sessions = SessionsStore.getSessions();
    if (typeof sessions !== "object") return null;

    const sorted = Object.values(sessions).sort(({ status: a }, { status: b }) => {
        if (a === b) return 0;
        if (a === "online") return 1;
        if (b === "online") return -1;
        if (a === "idle") return 1;
        if (b === "idle") return -1;
        return 0;
    });

    return sorted.reduce((acc, session) => {
        if (session.clientInfo.client !== "unknown") acc[session.clientInfo.client] = session.status;
        return acc;
    }, {} as ClientStatusMap);
}

function Indicators({ statusMap, small }: { statusMap: ClientStatusMap; small: boolean; }) {
    const icons = Object.entries(statusMap).map(([platform, status]) => (
        <PlatformIconView
            key={platform}
            platform={platform as DiscordPlatform}
            status={status as OnlineStatus}
            small={small}
        />
    ));

    if (!icons.length) return null;
    return <span className="xcord-platform-indicator">{icons}</span>;
}

function OwnIndicators({ small }: { small: boolean; }) {
    const statusMap = useStateFromStores([SessionsStore], getOwnStatus);
    return statusMap ? <Indicators statusMap={statusMap} small={small} /> : null;
}

function OtherIndicators({ user, small }: { user: User; small: boolean; }) {
    const statusMap = useStateFromStores([PresenceStore], () => PresenceStore.getClientStatus(user.id));
    return statusMap ? <Indicators statusMap={statusMap} small={small} /> : null;
}

function render(user: User | null | undefined, small: boolean) {
    if (!user || user.bot) return null;
    if (user.id === AuthenticationStore.getId()) return <OwnIndicators small={small} />;
    return <OtherIndicators user={user} small={small} />;
}

const profileBadge: ProfileBadge = {
    id: "xcord-platform-indicator-wrapper",
    getBadges: ({ userId }: BadgeUserArgs) => {
        const user = UserStore.getUser(userId);
        if (!user || user.bot) return [];

        const status = user.id === AuthenticationStore.getId()
            ? getOwnStatus()
            : PresenceStore.getClientStatus(user.id);
        if (!status) return [];

        return Object.entries(status).map(([platform, value]) => ({
            key: `xcord-platform-indicator-${platform}`,
            id: `xcord-platform-indicator-${platform}`,
            component: () => (
                <span className="xcord-platform-indicator">
                    <PlatformIconView platform={platform as DiscordPlatform} status={value as OnlineStatus} small={false} />
                </span>
            )
        }));
    },
    position: BadgePosition.START
};

export default definePlugin({
    name: "PlatformIndicator",
    title: "Appareil utilisé",
    description: "Montre sur quel appareil un membre est connecté : ordinateur, navigateur, mobile, console ou VR.",
    category: "members",
    enabledByDefault: true,

    start() {
        addMemberListDecorator("xcord-platform-indicator", ({ user }) => render(user, true));
        addMessageDecoration("xcord-platform-indicator", props => render(props.message?.author as User | undefined, false));
        addProfileBadge(profileBadge);
    },

    stop() {
        removeMemberListDecorator("xcord-platform-indicator");
        removeMessageDecoration("xcord-platform-indicator");
        removeProfileBadge(profileBadge);
    }
});
