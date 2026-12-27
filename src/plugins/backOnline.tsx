/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addContextMenuPatch, type NavContextMenuPatchCallback, removeContextMenuPatch } from "@api/ContextMenu";
import { get, set } from "@api/DataStore";
import { showNotification } from "@api/Notifications";
import type { User } from "@vencord/discord-types";
import { FluxDispatcher, Menu, openUserProfileModal, React, showToast, UserStore } from "@webpack/common";

import { definePlugin } from "./types";

const WATCHED_KEY = "xcord-back-online";

let watched = new Set<string>();
const lastStatus = new Map<string, string>();

interface PresencePayload {
    updates?: Array<{ user?: { id?: string; }; status?: string; }>;
}

function isOnline(status?: string) {
    return status === "online" || status === "idle" || status === "dnd" || status === "streaming";
}

async function persist() {
    await set(WATCHED_KEY, [...watched]).catch(() => undefined);
}

function onPresenceUpdates(payload: PresencePayload) {
    for (const update of payload?.updates ?? []) {
        const userId = update.user?.id;
        if (!userId || !watched.has(userId)) continue;

        const previous = lastStatus.get(userId);
        lastStatus.set(userId, update.status ?? "offline");
        if (isOnline(previous) || !isOnline(update.status)) continue;

        const user = UserStore.getUser(userId);
        void showNotification({
            title: `${user?.globalName ?? user?.username ?? "Un contact"} est en ligne`,
            body: "Tu avais demandé à être prévenu.",
            color: "#23a55a",
            onClick: () => openUserProfileModal({ userId })
        });
    }
}

const patch: NavContextMenuPatchCallback = (children, props: { user?: User; }) => {
    const user = props?.user;
    if (!user || user.bot) return;

    const isWatched = watched.has(user.id);

    children.push(
        <Menu.MenuGroup>
            <Menu.MenuItem
                id="xcord-back-online"
                label={isWatched ? "Ne plus surveiller le retour en ligne" : "Prévenir quand cette personne revient"}
                action={() => {
                    if (isWatched) watched.delete(user.id);
                    else watched.add(user.id);

                    void persist();
                    showToast({ text: isWatched ? "Surveillance retirée" : "Tu seras prévenu", variant: "success" });
                }}
            />
        </Menu.MenuGroup>
    );
};

export default definePlugin({
    name: "BackOnline",
    title: "Retour en ligne",
    description: "Te prévient quand une personne que tu as choisie repasse en ligne. Clic droit sur son nom pour la surveiller.",
    category: "members",

    start() {
        void get<string[]>(WATCHED_KEY)
            .then(stored => { watched = new Set(Array.isArray(stored) ? stored : []); })
            .catch(() => undefined);

        FluxDispatcher.subscribe("PRESENCE_UPDATES", onPresenceUpdates as any);
        addContextMenuPatch(["user-context", "user-profile-actions"], patch);
    },

    stop() {
        FluxDispatcher.unsubscribe("PRESENCE_UPDATES", onPresenceUpdates as any);
        removeContextMenuPatch(["user-context", "user-profile-actions"], patch);
        lastStatus.clear();
    }
});
