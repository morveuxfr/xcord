/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addMessagePreSendListener, type MessageSendListener, removeMessagePreSendListener } from "@api/MessageEvents";
import { stripTrackingFromUrl } from "@shared/opsec";

import { definePlugin } from "./types";

const URL_PATTERN = /https?:\/\/\S+/g;

const listener: MessageSendListener = (_channelId, message) => {
    if (!message.content) return;

    message.content = message.content.replace(URL_PATTERN, url => {
        // keep any trailing punctuation that the greedy match swallowed
        const trailing = /[).,!?]+$/.exec(url)?.[0] ?? "";
        const bare = trailing ? url.slice(0, -trailing.length) : url;
        return stripTrackingFromUrl(bare) + trailing;
    });
};

export default definePlugin({
    name: "ClearURLs",
    title: "Liens propres",
    description: "Retire les paramètres de suivi des liens que tu envoies (utm_, fbclid, si_, et compagnie).",
    category: "privacy",
    enabledByDefault: true,

    start() {
        addMessagePreSendListener(listener);
    },

    stop() {
        removeMessagePreSendListener(listener);
    }
});
