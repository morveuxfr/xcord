/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Discord removes window.sessionStorage once it has loaded, so keep our own reference.
const storage = window.sessionStorage;
const KEY = "xcord-safe-mode";

/** This page was loaded without plugins, themes or custom CSS. Lasts until xCord is closed. */
export const isSafeMode = storage?.getItem(KEY) === "1";

export function setSafeMode(on: boolean) {
    if (on) storage.setItem(KEY, "1");
    else storage.removeItem(KEY);
    location.reload();
}

// Sent by Phoenix's tray menu, for when the interface itself is broken.
window.addEventListener("xcord-safe-mode", () => setSafeMode(true));
