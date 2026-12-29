/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { NativeImage, nativeImage } from "electron";
import sheetBase64 from "file://trayIcons.png?base64";
import fs from "fs";

// Drawn by scripts/generateXcordIcon.mjs: a row per state, a column per size, in cells of 80 pixels.
const CELL = 80;
const STATES = ["", "-unread", "-connected", "-speaking", "-muted", "-deafened"];
const SCALES = ["1", "1.25", "1.33", "1.4", "1.5", "1.8", "2", "2.5", "3", "4", "5"];
const TRAY_FILE = /[\\/]systemtray[\\/]win32[\\/]tray(-\w+)?(?:@([\d.]+)x)?\.png$/;

/** Discord reads its tray icons from files, and picks the size for the screen: only their content changes. */
export function patchTrayIcons() {
    const { readFileSync } = fs;
    let sheet: NativeImage | undefined;

    fs.readFileSync = function (this: unknown, ...args: Parameters<typeof readFileSync>) {
        const match = typeof args[0] === "string" && TRAY_FILE.exec(args[0]);
        if (match) {
            const row = STATES.indexOf(match[1] ?? "");
            const column = SCALES.indexOf(match[2] ?? "1");
            if (row !== -1 && column !== -1) {
                const size = Math.floor(16 * Number(SCALES[column]) + 0.5);
                sheet ??= nativeImage.createFromBuffer(Buffer.from(sheetBase64, "base64"));
                return sheet.crop({ x: column * CELL, y: row * CELL, width: size, height: size }).toPNG();
            }
        }
        return Reflect.apply(readFileSync, this, args);
    } as typeof readFileSync;
}
