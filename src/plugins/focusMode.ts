/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./focusMode.css";

import { showToast } from "@webpack/common";

import { pluginSettings } from "./index";
import { definePlugin } from "./types";

const PARTS = ["servers", "channels", "members"] as const;

let active = false;

function apply() {
    const settings = pluginSettings<Record<typeof PARTS[number], boolean>>("FocusMode");
    for (const part of PARTS)
        document.documentElement.toggleAttribute(`data-xcord-focus-${part}`, active && settings[part]);
}

// Not saved: after a restart the whole interface is always there.
export function toggleFocusMode() {
    active = !active;
    apply();
    if (active) showToast({ text: "Mode concentration : Ctrl+Maj+X pour revenir" });
}

function onKeyDown(event: KeyboardEvent) {
    if (!event.ctrlKey || !event.shiftKey || event.altKey || event.key.toLowerCase() !== "x") return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) toggleFocusMode();
}

export default definePlugin({
    name: "FocusMode",
    title: "Mode concentration",
    description: "Ctrl+Maj+X cache les colonnes autour de la conversation, et les remet. Les boutons micro et casque sont cachés avec les salons.",
    category: "interface",
    enabledByDefault: true,
    settings: {
        servers: { type: "boolean", label: "Cacher les serveurs", default: true },
        channels: { type: "boolean", label: "Cacher les salons et ton profil", default: true },
        members: { type: "boolean", label: "Cacher les membres", default: true }
    },

    start() {
        document.addEventListener("keydown", onKeyDown, true);
    },

    stop() {
        document.removeEventListener("keydown", onKeyDown, true);
        active = false;
        apply();
    },

    onSettingChange: apply
});
