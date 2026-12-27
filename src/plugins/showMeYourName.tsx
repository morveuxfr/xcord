/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./showMeYourName.css";

import ErrorBoundary from "@components/ErrorBoundary";
import type { Channel, Message, User } from "@vencord/discord-types";
import { React, RelationshipStore, StreamerModeStore } from "@webpack/common";

import { pluginSettings } from "./index";
import { definePlugin } from "./types";

// Ported from Vencord's ShowMeYourName plugin (Rini, TheKodeToad, rae).
interface UsernameProps {
    author: { nick: string; authorId: string; };
    channel: Channel;
    message: Message;
    withMentionPrefix?: boolean;
    isRepliedMessage: boolean;
    userOverride?: User;
}

function Username({ author, channel, message, isRepliedMessage, withMentionPrefix, userOverride }: UsernameProps) {
    const { mode, inReplies } = pluginSettings("ShowMeYourName");
    const user = userOverride ?? message.author;
    const username = StreamerModeStore.enabled ? user.username[0] + "…" : user.username;
    const nick = (channel.isPrivate() && RelationshipStore.getNickname(author.authorId)) || author.nick;
    const prefix = withMentionPrefix ? "@" : "";

    if (isRepliedMessage && !inReplies || username.toLowerCase() === nick.toLowerCase()) return <>{prefix}{nick}</>;
    if (mode === "user") return <>{prefix}{username}</>;

    const [first, second] = mode === "user-nick" ? [username, nick] : [nick, username];
    return <>{prefix}{first} <span className="xcord-smyn-suffix">{second}</span></>;
}

const plugin = {
    ...definePlugin({
        name: "ShowMeYourName",
        title: "Pseudo et nom",
        description: "Affiche le vrai nom d'utilisateur à côté du pseudo dans les messages.",
        category: "members",
        enabledByDefault: true,
        restartNeeded: true,
        settings: {
            mode: {
                type: "select",
                label: "Affichage",
                default: "nick-user",
                options: [
                    { label: "Pseudo (utilisateur)", value: "nick-user" },
                    { label: "Utilisateur (pseudo)", value: "user-nick" },
                    { label: "Utilisateur seulement", value: "user" }
                ]
            },
            inReplies: { type: "boolean", label: "Aussi dans les réponses", default: false }
        },
        patches: [{
            find: '="SYSTEM_TAG"',
            replacement: {
                match: /(?<=onContextMenu:\i,children:)\i\?(?=.{0,100}?user[Nn]ame:)/,
                replace: "$self.renderUsername(arguments[0]),_oldChildren:$&"
            }
        }]
    }),

    renderUsername: (props: UsernameProps) => (
        <ErrorBoundary fallback={() => <>{props.author?.nick}</>}>
            <Username {...props} />
        </ErrorBoundary>
    )
};

export default plugin;
