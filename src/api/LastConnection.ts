/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { get, set } from "@api/DataStore";

const CONNECTION_KEY = "xcord-connection-times";

interface ConnectionRecord {
    lastConnection?: number;
    currentConnection?: number;
}

let recorded: Promise<void> | undefined;

async function readRecord(): Promise<ConnectionRecord> {
    try {
        return (await get<ConnectionRecord>(CONNECTION_KEY)) ?? {};
    } catch {
        return {};
    }
}

async function doRecordConnection(): Promise<void> {
    const previous = await readRecord();
    const now = Date.now();
    const record: ConnectionRecord = {
        lastConnection: previous.currentConnection ?? previous.lastConnection,
        currentConnection: now
    };

    try {
        await set(CONNECTION_KEY, record);
    } catch {
        // IndexedDB can be unavailable in hardened profiles. Keep the in-memory value.
        recordedRecord = record;
    }
}

let recordedRecord: ConnectionRecord | undefined;

export function recordConnection(): Promise<void> {
    return recorded ??= doRecordConnection().catch(() => undefined);
}

export async function getConnectionTimes(): Promise<ConnectionRecord> {
    if (recordedRecord) return recordedRecord;
    return readRecord();
}

export function formatLastConnection(timestamp: number, now = Date.now()): string {
    const seconds = Math.max(0, Math.floor((now - timestamp) / 1000));
    if (seconds < 60) return "à l'instant";

    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `il y a ${minutes} minute${minutes === 1 ? "" : "s"}`;

    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `il y a ${hours} heure${hours === 1 ? "" : "s"}`;

    const days = Math.floor(hours / 24);
    if (days < 7) return `il y a ${days} jour${days === 1 ? "" : "s"}`;

    return `le ${new Date(timestamp).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" })}`;
}
