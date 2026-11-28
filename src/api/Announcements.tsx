/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { get as getData, set as setData } from "@api/DataStore";
import { showNotice } from "@api/Notices";
import { showNotification } from "@api/Notifications";
import { Settings } from "@api/Settings";
import { Logger } from "@utils/Logger";
import { React } from "@webpack/common";

const logger = new Logger("xCord:Messages", "#5865f2");
const SEEN_KEY = "xcord-announcements-seen";
const MAX_SEEN = 200;

export const DEFAULT_ANNOUNCEMENTS_URL = "https://raw.githubusercontent.com/morveuxfr/xcord/main/announcements.json";

interface Announcement {
    id: string;
    title: string;
    body: string;
    url?: string;
    buttonText?: string;
}

function isHttpsUrl(value: unknown): value is string {
    if (typeof value !== "string" || !value.trim()) return false;
    try {
        return new URL(value).protocol === "https:";
    } catch {
        return false;
    }
}

function cleanString(value: unknown, fallback: string, max: number) {
    return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : fallback;
}

function parseAnnouncements(raw: unknown): Announcement[] {
    if (typeof raw !== "object" || raw === null || !Array.isArray((raw as any).messages)) return [];

    return (raw as any).messages.map((item: unknown): Announcement | null => {
        if (typeof item !== "object" || item === null) return null;

        const record = item as Record<string, unknown>;
        const id = cleanString(record.id, "", 120);
        if (!id) return null;

        return {
            id,
            title: cleanString(record.title, "Message xCord", 120),
            body: cleanString(record.body, "", 2000),
            url: isHttpsUrl(record.url) ? record.url : undefined,
            buttonText: cleanString(record.buttonText, "OK", 40)
        };
    }).filter((item: Announcement | null): item is Announcement => item !== null && Boolean(item.body));
}

export async function clearSeenAnnouncements() {
    await setData(SEEN_KEY, []);
}

export async function checkAnnouncements() {
    if (IS_REPORTER || !Settings.announcementsEnabled) return;

    const url = Settings.announcementsUrl?.trim() || DEFAULT_ANNOUNCEMENTS_URL;
    if (!isHttpsUrl(url)) {
        logger.error(`URL invalide: ${url}`);
        return;
    }

    try {
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);

        const announcements = parseAnnouncements(await res.json());
        const seen = new Set(await getData<string[]>(SEEN_KEY) ?? []);
        const unseen = announcements.filter(a => !seen.has(a.id));
        if (!unseen.length) return;

        await setData(SEEN_KEY, [...seen, ...unseen.map(a => a.id)].slice(-MAX_SEEN));

        for (const announcement of unseen) {
            if (announcement.id.startsWith("xcord-update-")) {
                void showNotification({
                    title: announcement.title,
                    body: announcement.body,
                    color: "#5865F2"
                });
            }

            showNotice({
                message: (
                    <div className="xcord-announcement">
                        <strong>{announcement.title}</strong>
                        <div>{announcement.body}</div>
                    </div>
                ),
                buttonText: announcement.buttonText ?? "OK",
                callback: () => {
                    if (announcement.url) void VencordNative.native.openExternal(announcement.url);
                }
            });
        }
    } catch (error) {
        logger.error("Impossible de charger les messages", error);
    }
}
