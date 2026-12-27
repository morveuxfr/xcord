/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { get, set } from "@api/DataStore";
import { Settings } from "@api/Settings";
import { exportSettings, importSettings } from "@api/SettingsSync/offline";
import { Logger } from "@utils/Logger";

const logger = new Logger("xCord:Backup", "#5865f2");
const KEY = "xcord-auto-backups";
const MAX_COPIES = 7;
const DAY = 24 * 60 * 60_000;
const CHECK_INTERVAL = 60 * 60_000;

export interface SettingsCopy {
    at: number;
    data: string;
}

export async function getCopies(): Promise<SettingsCopy[]> {
    const copies = await get<SettingsCopy[]>(KEY);
    return Array.isArray(copies) ? copies : [];
}

/** Saves the current settings, newest first. Returns false when nothing changed since the last copy. */
export async function createCopy(now = Date.now()) {
    const data = await exportSettings({ minify: true });
    const copies = await getCopies();
    if (copies[0]?.data === data) return false;

    await set(KEY, [{ at: now, data }, ...copies].slice(0, MAX_COPIES));
    return true;
}

export async function deleteCopy(at: number) {
    await set(KEY, (await getCopies()).filter(copy => copy.at !== at));
}

/** The current settings are copied first, so a restore can be undone. */
export async function restoreCopy(copy: SettingsCopy) {
    await createCopy();
    await importSettings(copy.data);
}

async function run() {
    if (!Settings.xcordAutoBackup) return;
    const [latest] = await getCopies();
    if (!latest || Date.now() - latest.at >= DAY) await createCopy();
}

export function startAutoBackup() {
    const runSafely = () => void run().catch(error => logger.error("Copie automatique impossible", error));
    runSafely();
    setInterval(runSafely, CHECK_INTERVAL);
}
