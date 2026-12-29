/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./wallpaper.css";

import { get, set } from "@api/DataStore";
import { userStyleRootNode } from "@api/Styles";
import { createAndAppendStyle } from "@utils/css";
import { chooseFile } from "@utils/web";
import { showToast } from "@webpack/common";

import { isPluginEnabled, pluginSettings } from "./index";
import { definePlugin } from "./types";

const IMAGE_KEY = "xcord-wallpaper";

let url: string | undefined;
let style: HTMLStyleElement | undefined;

const clamp = (value: any, max: number) => Math.min(max, Math.max(0, Number(value) || 0));

// Neither the style nor the class of <html>: Discord rewrites both, the class at every focus change.
function applySettings() {
    if (!url) return;
    const { dim, blur } = pluginSettings("Wallpaper");
    style ??= createAndAppendStyle("xcord-wallpaper", userStyleRootNode);
    style.textContent = `:root {
        --xcord-wallpaper-image: url("${url}");
        --xcord-wallpaper-dim: ${clamp(dim, 100)}%;
        --xcord-wallpaper-blur: ${clamp(blur, 50)}px;
    }`;
}

function clear() {
    document.documentElement.removeAttribute("data-xcord-wallpaper");
    style?.remove();
    style = undefined;
    if (url) URL.revokeObjectURL(url);
    url = undefined;
}

function show(image: Blob) {
    clear();
    url = URL.createObjectURL(image);
    applySettings();
    document.documentElement.setAttribute("data-xcord-wallpaper", "");
}

async function choose() {
    const file = await chooseFile("image/*");
    if (!file) return;
    if (!file.type.startsWith("image/")) return showToast({ text: "Ce fichier n'est pas une image", variant: "critical" });

    try {
        await set(IMAGE_KEY, file);
        if (isPluginEnabled("Wallpaper")) show(file);
        showToast({ text: "Fond d'écran enregistré", variant: "success" });
    } catch {
        showToast({ text: "Impossible d'enregistrer l'image", variant: "critical" });
    }
}

export default definePlugin({
    name: "Wallpaper",
    title: "Fond d'écran",
    description: "Met une image de ton PC en fond de Discord. Active le plugin, puis choisis l'image.",
    category: "interface",
    settings: {
        image: { type: "action", label: "Image", description: "Elle reste sur ton PC.", button: "Choisir une image", default: undefined, onClick: () => void choose() },
        dim: { type: "number", label: "Assombrir (%)", default: 60, min: 0, max: 100 },
        blur: { type: "number", label: "Flou (px)", default: 0, min: 0, max: 50 }
    },

    start() {
        void get<Blob>(IMAGE_KEY).then(image => {
            if (image && isPluginEnabled("Wallpaper")) show(image);
        });
    },

    stop: clear,
    onSettingChange: applySettings
});
