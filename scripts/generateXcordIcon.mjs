#!/usr/bin/node
/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// @ts-check

// Draws the images that cannot be SVG, with the browser of this PC (Edge, or CHROMIUM_BIN):
//   the Vyx icon, from src/assets/vyx-logo.svg
//   src/main/trayIcons.png, the icons next to the Windows clock (read by src/main/trayIcons.ts)

import { readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import puppeteer from "puppeteer-core";
import { fileURLToPath } from "url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const LOGO = readFileSync(join(ROOT, "src", "assets", "vyx-logo.svg"), "utf8");

const WHITE = "#ffffff";
const GREEN = "#3ddc84";
const RED = "#ff4d57";

// Tray icons, in a 32 x 32 box.
const line = (d, color, width) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const shape = (d, color) => `<path d="${d}" fill="${color}"/>`;
const without = (id, hole, content) => `<mask id="${id}"><rect width="32" height="32" fill="#fff"/>${hole}</mask><g mask="url(#${id})">${content}</g>`;
const bars = (heights, color) => heights.map((height, i) => line(`M${10.8 + i * 5.2} ${15.2 - height}v${2 * height}`, color, 2.8)).join("");
const crossed = (id, slash, content) => without(id, line(slash, "#000", 6.6), content) + line(slash, RED, 3);

const BUBBLE = "M16 3.6c7.2 0 12.8 5 12.8 11.6S23.2 26.8 16 26.8c-1.5 0-3-.2-4.3-.6L5.6 29l1.2-5.6C4.5 21.3 3.2 18.4 3.2 15.2 3.2 8.6 8.8 3.6 16 3.6Z";
const MICROPHONE = shape("M16 3a5 5 0 0 1 5 5v7a5 5 0 0 1-10 0V8a5 5 0 0 1 5-5Z", WHITE) + line("M6.8 15a9.2 9.2 0 0 0 18.4 0M16 24.4V29", WHITE, 2.7);
const HEADPHONES = line("M4.6 20v-4a11.4 11.4 0 0 1 22.8 0v4", WHITE, 2.8) + line("M6 20.5v5M26 20.5v5", WHITE, 5.6);

const STATES = [
    shape(BUBBLE, WHITE),
    without("unread", '<circle cx="25.4" cy="6.6" r="7.8" fill="#000"/>', shape(BUBBLE, WHITE)) + `<circle cx="25.4" cy="6.6" r="5.4" fill="${RED}"/>`,
    line(BUBBLE, WHITE, 2.7) + bars([1.5, 4, 1.5], WHITE),
    without("speaking", bars([2.5, 6, 2.5], "#000"), shape(BUBBLE, GREEN)),
    crossed("muted", "M5.5 5.5 26.5 26.5", MICROPHONE),
    crossed("deafened", "M8.6 4.4 20.6 28", HEADPHONES)
];
const SIZES = [16, 20, 21, 22, 24, 29, 32, 40, 48, 64, 80];
const CELL = 80;

// The dark edge keeps the white icons visible on a light taskbar.
const sheet = STATES.map((content, row) => SIZES.map((size, column) =>
    `<svg viewBox="0 0 32 32" width="${size}" height="${size}" style="position:absolute;left:${column * CELL}px;top:${row * CELL}px;overflow:hidden;filter:drop-shadow(0 0 ${size / 32}px rgb(0 0 0 / 75%)) drop-shadow(0 0 ${size / 32}px rgb(0 0 0 / 45%))">${content.replace(/(id="|url\(#)/g, `$1s${size}`)}</svg>`
).join("")).join("");

const browser = await puppeteer.launch({ executablePath: process.env.CHROMIUM_BIN ?? "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" });
try {
    const page = await browser.newPage();

    /** @param {string} html @param {number} width @param {number} height @param {string[]} path */
    const draw = async (html, width, height, ...path) => {
        await page.setViewport({ width, height });
        await page.setContent(`<body style="margin:0;background:transparent">${html}</body>`);
        writeFileSync(join(ROOT, ...path), await page.screenshot({ omitBackground: true }));
        console.log(`[Vyx] ${path.join("/")} (${width}x${height})`);
    };

    const logo = size => LOGO.replace('width="100" height="100"', `width="${size}" height="${size}" style="display:block"`);
    await draw(logo(128), 128, 128, "browser", "icon.png");
    await draw(logo(256), 256, 256, "assets", "logo.png");
    await draw(logo(256), 256, 256, "src", "main", "icon.png");
    await draw(sheet, SIZES.length * CELL, STATES.length * CELL, "src", "main", "trayIcons.png");
} finally {
    await browser.close();
}
