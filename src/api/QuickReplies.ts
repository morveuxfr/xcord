/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Settings } from "@api/Settings";
import { insertTextIntoChatInputBox } from "@utils/discord";

export interface QuickReply {
    id: string;
    title: string;
    text: string;
}

export const MAX_REPLY_LENGTH = 2000;

/** Adds the reply, or replaces the one with the same id. */
export function saveQuickReply(reply: QuickReply) {
    const current = Settings.xcordQuickReplies;
    Settings.xcordQuickReplies = current.some(entry => entry.id === reply.id)
        ? current.map(entry => entry.id === reply.id ? reply : entry)
        : [...current, reply];
}

export function deleteQuickReply(id: string) {
    Settings.xcordQuickReplies = Settings.xcordQuickReplies.filter(entry => entry.id !== id);
}

/** Puts the text in the message box. Never sends it. */
export function insertQuickReply(reply: QuickReply) {
    insertTextIntoChatInputBox(reply.text);
}
