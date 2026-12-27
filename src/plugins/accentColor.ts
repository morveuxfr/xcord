/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { userStyleRootNode } from "@api/Styles";
import { createAndAppendStyle } from "@utils/css";

import { pluginSettings } from "./index";
import { definePlugin } from "./types";

// Every shade of Discord's blue is built from one of these "hue saturation% lightness%" variables.
const VARIABLES = [
    ...Array.from({ length: 100 }, (_, i) => `--blurple-${i + 1}-hsl`),
    ...Array.from({ length: 100 }, (_, i) => `--opacity-blurple-${i + 1}-hsl`),
    ...Array.from({ length: 91 }, (_, i) => `--brand-${i * 10}-hsl`),
    "--brand-gradient-blurple-hsl"
];
const DISCORD_LIGHTNESS = 64.7;

let style: HTMLStyleElement | undefined;

function toHsl(hex: string) {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), range = max - min;
    const l = (max + min) / 2;
    if (!range) return { h: 0, s: 0, l: l * 100 };

    const h = max === r ? (g - b) / range + 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
    return { h: h * 60 % 360, s: range / (1 - Math.abs(2 * l - 1)) * 100, l: l * 100 };
}

function clear() {
    style?.remove();
    style = undefined;
}

function apply() {
    clear(); // Discord's own values are read below, not ours
    const { color } = pluginSettings<{ color: string; }>("AccentColor");
    if (!/^#[\da-f]{6}$/i.test(color)) return;

    const { h, s, l } = toHsl(color);
    const root = getComputedStyle(document.documentElement);
    const rules = VARIABLES.flatMap(name => {
        const lightness = /([\d.]+)%\s*$/.exec(root.getPropertyValue(name))?.[1];
        if (!lightness) return [];
        const shade = Math.min(97, Math.max(3, Number(lightness) + l - DISCORD_LIGHTNESS));
        return `${name}: ${h.toFixed(1)} ${s.toFixed(1)}% ${shade.toFixed(1)}%;`;
    });
    style = createAndAppendStyle("xcord-accent", userStyleRootNode);
    style.textContent = `:root:root { ${rules.join(" ")} }`;
}

export default definePlugin({
    name: "AccentColor",
    title: "Couleur d'accent",
    description: "Remplace le bleu de Discord par ta couleur : boutons, liens de menu, sélection et interrupteurs. Une couleur très claire peut rendre le texte des boutons difficile à lire.",
    category: "interface",
    settings: {
        color: { type: "color", label: "Couleur", default: "#5865f2" }
    },

    start: apply,
    stop: clear,
    onSettingChange: () => { if (style) apply(); }
});
