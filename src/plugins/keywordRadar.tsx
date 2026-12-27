/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { showNotification } from "@api/Notifications";
import { AuthenticationStore, ChannelRouter, ChannelStore, FluxDispatcher, GuildStore } from "@webpack/common";

import { pluginSettings } from "./index";
import { definePlugin } from "./types";

const NAME = "KeywordRadar";

interface IncomingMessage {
    message?: {
        id?: string;
        content?: string;
        channel_id?: string;
        guild_id?: string;
        author?: { id?: string; username?: string; global_name?: string; bot?: boolean; };
    };
}

function watchedWords() {
    return String(pluginSettings(NAME).keywords ?? "")
        .split(",")
        .map(word => word.trim().toLowerCase())
        .filter(Boolean);
}

function matched(content: string) {
    const lower = content.toLowerCase();
    return watchedWords().find(word => lower.includes(word));
}

function onMessage(event: IncomingMessage) {
    const message = event?.message;
    const content = message?.content;
    const channelId = message?.channel_id;
    if (!content || !channelId) return;

    const { author } = message;
    if (!author?.id || author.id === AuthenticationStore.getId()) return;
    if (author.bot && pluginSettings(NAME).ignoreBots !== false) return;

    const word = matched(content);
    if (!word) return;

    const channel = ChannelStore.getChannel(channelId);
    const guild = message.guild_id ? GuildStore.getGuild(message.guild_id) : undefined;
    const where = [guild?.name, channel?.name && `#${channel.name}`].filter(Boolean).join(" ") || "Message privé";

    void showNotification({
        title: `« ${word} » · ${where}`,
        body: `${author.global_name ?? author.username ?? "Quelqu'un"} : ${content.slice(0, 180)}`,
        color: "#f0b232",
        onClick: () => ChannelRouter.transitionToChannel(channelId)
    });
}

export default definePlugin({
    name: NAME,
    title: "Alertes de mots-clés",
    description: "Surveille des mots sur tous tes serveurs, pas seulement tes mentions, et te prévient quand ils apparaissent.",
    category: "messages",

    settings: {
        keywords: {
            type: "string",
            label: "Mots surveillés",
            description: "Séparés par des virgules. Vide = rien n'est surveillé.",
            default: "",
            placeholder: "recrutement, giveaway, mon pseudo"
        },
        ignoreBots: {
            type: "boolean",
            label: "Ignorer les bots",
            default: true
        }
    },

    start() {
        FluxDispatcher.subscribe("MESSAGE_CREATE", onMessage as any);
    },

    stop() {
        FluxDispatcher.unsubscribe("MESSAGE_CREATE", onMessage as any);
    }
});
