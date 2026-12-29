/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./glass.css";

import { userStyleRootNode } from "@api/Styles";
import { createAndAppendStyle } from "@utils/css";

import { pluginSettings } from "./index";
import { definePlugin } from "./types";

let style: HTMLStyleElement | undefined;

function apply() {
    const { transparency } = pluginSettings("Glass");
    const solid = 100 - Math.min(90, Math.max(0, Number(transparency) || 0));
    style ??= createAndAppendStyle("xcord-glass", userStyleRootNode);
    style.textContent = `:root { --xcord-glass-solid: ${solid}%; }`;
    document.documentElement.setAttribute("data-xcord-glass", "");
}

export default definePlugin({
    name: "Glass",
    title: "Effet verre",
    description: "Rend les panneaux de Discord translucides. Derrière, ton fond d'écran Vyx flouté, ou un dégradé à ta couleur d'accent si tu n'en as pas.",
    category: "interface",
    enabledByDefault: true,
    settings: {
        transparency: { type: "number", label: "Transparence (%)", description: "Du bloc profil, des menus et des fenêtres flottantes.", default: 45, min: 0, max: 90 }
    },

    start: apply,
    stop() {
        document.documentElement.removeAttribute("data-xcord-glass");
        style?.remove();
        style = undefined;
    },
    onSettingChange: () => { if (style) apply(); }
});
