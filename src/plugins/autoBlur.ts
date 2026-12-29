/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./autoBlur.css";

import { pluginSettings } from "./index";
import { definePlugin } from "./types";

let timer: ReturnType<typeof setTimeout> | undefined;

const setBlurred = (on: boolean) => document.documentElement.toggleAttribute("data-xcord-blurred", on);

function onBlur() {
    clearTimeout(timer);
    const delay = Math.max(0, Number(pluginSettings("AutoBlur").delay) || 0) * 1000;
    // An embedded frame taking focus also fires "blur", but the page still has focus then.
    timer = setTimeout(() => { if (!document.hasFocus()) setBlurred(true); }, delay);
}

function onFocus() {
    clearTimeout(timer);
    setBlurred(false);
}

export default definePlugin({
    name: "AutoBlur",
    title: "Flou automatique",
    description: "Floute les messages et la liste des MP dès que tu passes sur une autre fenêtre.",
    category: "privacy",
    settings: {
        delay: { type: "number", label: "Attendre avant de flouter (secondes)", default: 0, min: 0, max: 600 }
    },

    start() {
        window.addEventListener("blur", onBlur);
        window.addEventListener("focus", onFocus);
    },

    stop() {
        window.removeEventListener("blur", onBlur);
        window.removeEventListener("focus", onFocus);
        onFocus();
    }
});
