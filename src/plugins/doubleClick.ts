/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ChannelStore, ComponentDispatch, EditMessageStore, FluxDispatcher, MessageActions, MessageStore, MessageTypeSets, PermissionsBits, PermissionStore, UserStore } from "@webpack/common";

import { definePlugin } from "./types";

/** Where a double click already does something. */
const INTERACTIVE = "a, button, input, textarea, video, audio, img, pre, [role='button'], [contenteditable='true']";
const EDITABLE_TYPES = new Set([0, 19]); // DEFAULT, REPLY

function onDoubleClick(event: MouseEvent) {
    const target = event.target as Element;
    // The small DM window uses the same ids, but has no place to reply or edit.
    if (event.button !== 0 || !target.closest || target.closest(INTERACTIVE) || target.closest(".xcord-side")) return;

    const [, channelId, messageId] = /^chat-messages-(\d+)-(\d+)$/.exec(target.closest("li[id^='chat-messages-']")?.id ?? "") ?? [];
    const channel = ChannelStore.getChannel(channelId);
    const message: any = channel && MessageStore.getMessage(channelId, messageId);
    if (!message || message.deleted || message.state !== "SENT") return;

    if (message.author.id === UserStore.getCurrentUser().id && EDITABLE_TYPES.has(message.type)) {
        if (EditMessageStore.isEditing(channelId, messageId)) return;
        MessageActions.startEditMessage(channelId, messageId, message.content);
    } else {
        if (!MessageTypeSets.REPLYABLE.has(message.type)) return;
        if (!channel.isPrivate() && !PermissionStore.can(PermissionsBits.SEND_MESSAGES, channel)) return;
        FluxDispatcher.dispatch({ type: "CREATE_PENDING_REPLY", channel, message, shouldMention: true, showMentionToggle: !channel.isPrivate() });
        ComponentDispatch.dispatchToLastSubscribed("TEXTAREA_FOCUS");
    }

    // The word selected by the double click.
    getSelection()?.removeAllRanges();
}

export default definePlugin({
    name: "DoubleClick",
    title: "Double-clic sur un message",
    description: "Double-clique sur un message pour y répondre, ou pour le modifier si c'est le tien.",
    category: "messages",
    enabledByDefault: true,

    start: () => document.addEventListener("dblclick", onDoubleClick),
    stop: () => document.removeEventListener("dblclick", onDoubleClick)
});
