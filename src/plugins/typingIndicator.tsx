/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./typingIndicator.css";

import ErrorBoundary from "@components/ErrorBoundary";
import { findComponentByCodeLazy } from "@webpack";
import { GuildMemberStore, React, RelationshipStore, SelectedChannelStore, Tooltip, TypingStore, UserGuildSettingsStore, UsernameUtils, UserStore, UserSummaryItem, useStateFromStores } from "@webpack/common";

import { pluginSettings } from "./index";
import { definePlugin } from "./types";

// Ported from Vencord's TypingIndicator plugin (Nuckyz, fawn, Sqaaakoi).
const ThreeDots = findComponentByCodeLazy("Math.min(1,Math.max(", "dotRadius:");

function Indicator({ channelId, guildId }: { channelId: string; guildId: string; }) {
    const userIds = useStateFromStores(
        [TypingStore],
        () => Object.keys(TypingStore.getTypingUsers(channelId)),
        [channelId],
        (a, b) => a.length === b.length && a.every((id, i) => id === b[i])
    );
    const currentChannelId = useStateFromStores([SelectedChannelStore], () => SelectedChannelStore.getChannelId());

    const settings = pluginSettings("TypingIndicator");
    if (!settings.mutedChannels && UserGuildSettingsStore.isChannelMuted(guildId, channelId)) return null;
    if (!settings.currentChannel && currentChannelId === channelId) return null;

    const myId = UserStore.getCurrentUser()?.id;
    const users = userIds
        .filter(id => id !== myId && !RelationshipStore.isBlocked(id) && !RelationshipStore.isIgnored(id))
        .map(id => UserStore.getUser(id))
        .filter(Boolean);
    if (!users.length) return null;

    const names = users.slice(0, 3).map(user => GuildMemberStore.getNick(guildId, user.id) ?? UsernameUtils.getName(user));
    const text = users.length > 3
        ? "Plusieurs personnes écrivent…"
        : `${names.join(", ")} ${names.length > 1 ? "écrivent" : "écrit"}…`;

    return (
        <Tooltip text={text}>
            {props => (
                <div className="xcord-typing" {...props}>
                    <UserSummaryItem
                        users={users}
                        guildId={guildId}
                        renderIcon={false}
                        max={3}
                        showDefaultAvatarsForNullUsers
                        size={16}
                    />
                    <ThreeDots dotRadius={3} themed={true} />
                </div>
            )}
        </Tooltip>
    );
}

const plugin = {
    ...definePlugin({
        name: "TypingIndicator",
        title: "Qui est en train d'écrire",
        description: "Montre dans la liste des salons où quelqu'un est en train d'écrire.",
        category: "interface",
        enabledByDefault: true,
        restartNeeded: true,
        settings: {
            currentChannel: { type: "boolean", label: "Aussi pour le salon ouvert", default: true },
            mutedChannels: { type: "boolean", label: "Aussi pour les salons en sourdine", default: false }
        },
        patches: [
            {
                find: "UNREAD_IMPORTANT:",
                replacement: {
                    match: /\.Children\.count.+?:null(?<=,channel:(\i).+?)/,
                    replace: "$&,$self.renderIndicator($1.id,$1.getGuildId())"
                }
            },
            {
                // The thread "spine" on the left
                find: "M0 15H2c0 1.6569",
                replacement: {
                    match: /\(\i,\{thread:(\i),countInVoice:.{0,200}?\]\}\)(?=\])/,
                    replace: "$&,$self.renderIndicator($1.id,$1.getGuildId())"
                }
            }
        ]
    }),

    renderIndicator: (channelId: string, guildId: string) => (
        <ErrorBoundary noop>
            <Indicator channelId={channelId} guildId={guildId} />
        </ErrorBoundary>
    )
};

export default plugin;
