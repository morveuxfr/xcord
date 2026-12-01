/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addMemberListDecorator, removeMemberListDecorator } from "@api/MemberListDecorators";
import { addMessageDecoration, removeMessageDecoration } from "@api/MessageDecorations";
import { MemberLastSeenLabel } from "@components/xcord/MemberLastSeen";
import type { User } from "@vencord/discord-types";
import { React } from "@webpack/common";

import { pluginSettings } from "./index";
import { definePlugin } from "./types";

const NAME = "LastSeen";

let onMessages = false;

function applyMessageDecoration() {
    const wanted = pluginSettings(NAME).onMessages === true;
    if (wanted === onMessages) return;

    onMessages = wanted;
    if (wanted) {
        addMessageDecoration("xcord-last-seen", props => {
            const author = props.message?.author as User | undefined;
            if (!author || author.bot) return null;
            return <MemberLastSeenLabel userId={author.id} compact />;
        });
    } else {
        removeMessageDecoration("xcord-last-seen");
    }
}

export default definePlugin({
    name: NAME,
    description: "Affiche depuis combien de temps un membre est hors ligne, dans la liste des membres et sur son profil.",
    category: "members",
    enabledByDefault: true,

    settings: {
        onMessages: {
            type: "boolean",
            label: "Afficher aussi sur les messages",
            description: "Répète la durée à côté de chaque message. Utile, mais chargé.",
            default: false
        }
    },

    start() {
        addMemberListDecorator("xcord-last-seen", ({ user }) =>
            user?.bot ? null : <MemberLastSeenLabel userId={user.id} />
        );
        applyMessageDecoration();
    },

    stop() {
        removeMemberListDecorator("xcord-last-seen");
        if (onMessages) {
            removeMessageDecoration("xcord-last-seen");
            onMessages = false;
        }
    },

    onSettingChange() {
        applyMessageDecoration();
    }
});
