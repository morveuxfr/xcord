/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { get, set } from "@api/DataStore";
import { GuildMemberStore, GuildStore, PresenceStore, UserStore } from "@webpack/common";

const LAST_SEEN_KEY = "xcord-member-last-seen";
const FLUSH_DELAY = 5000;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const DETECT_INTERVAL = 15_000;
export const MEMBER_LAST_SEEN_EVENT = "xcord-member-last-seen-update";

interface MemberLastSeenEntry {
    lastSeen?: number;
    offlineSince?: number;
}

type MemberLastSeen = Record<string, MemberLastSeenEntry>;
type StoredMemberLastSeen = Record<string, number | MemberLastSeenEntry>;

interface PresenceEntry {
    user?: { id?: string; };
    status?: string;
    processedAtTimestamp?: number;
}

let times: MemberLastSeen = {};
let loaded: Promise<void> | undefined;
let flushTimer: ReturnType<typeof setTimeout> | undefined;
let detectorStarted = false;

function isOnlineStatus(status?: string) {
    return status === "online" || status === "idle" || status === "dnd" || status === "streaming";
}

export function isMemberOffline(status?: string) {
    return !isOnlineStatus(status);
}

function notifyLabels() {
    if (typeof window !== "undefined") window.dispatchEvent(new Event(MEMBER_LAST_SEEN_EVENT));
}

function scheduleFlush() {
    if (flushTimer) return;
    flushTimer = setTimeout(() => {
        flushTimer = undefined;
        void set(LAST_SEEN_KEY, times).catch(() => undefined);
    }, FLUSH_DELAY);
}

function markPresence(userId: string, status: string, timestamp: number) {
    const previous = times[userId] ?? {};
    const next: MemberLastSeenEntry = {
        lastSeen: Math.max(previous.lastSeen ?? 0, timestamp)
    };

    if (status === "offline") {
        // Offline transitions carry the real last-seen timestamp; ignoring them freezes the value at the previous online presence.
        next.offlineSince = Math.max(previous.offlineSince ?? 0, timestamp);
    }

    if (next.lastSeen === previous.lastSeen && next.offlineSince === previous.offlineSince) return;

    times[userId] = next;
    scheduleFlush();
    notifyLabels();
}

function markOfflineSince(userId: string, timestamp: number) {
    const previous = times[userId] ?? {};
    if (previous.offlineSince) return;

    times[userId] = {
        lastSeen: previous.lastSeen,
        offlineSince: timestamp
    };
    scheduleFlush();
    notifyLabels();
}

function collectKnownUserIds() {
    const ids = new Set<string>();
    const users: Record<string, { id?: string; bot?: boolean; }> = (UserStore as any)?.getUsers?.() ?? {};
    const guilds: Record<string, unknown> = (GuildStore as any)?.getGuilds?.() ?? {};

    for (const user of Object.values(users)) {
        if (user?.id && !user.bot) ids.add(user.id);
    }

    for (const guildId of Object.keys(guilds)) {
        const memberIds: string[] = (GuildMemberStore as any)?.getMemberIds?.(guildId) ?? [];
        for (const userId of memberIds) {
            if (!users[userId]?.bot) ids.add(userId);
        }
    }

    return ids;
}

function scanPresences() {
    const getStatus = (PresenceStore as any)?.getStatus;
    if (typeof getStatus !== "function") return;

    const now = Date.now();
    for (const userId of collectKnownUserIds()) {
        const status = getStatus.call(PresenceStore, userId);
        if (!status) continue;

        if (isOnlineStatus(status)) {
            if (times[userId]?.offlineSince) markPresence(userId, status, now);
            continue;
        }

        markOfflineSince(userId, now);
    }
}

export function startMemberLastSeenDetector() {
    if (detectorStarted) return;
    detectorStarted = true;

    scanPresences();
    setInterval(scanPresences, DETECT_INTERVAL);

    if (typeof document !== "undefined") {
        document.addEventListener("visibilitychange", () => {
            if (!document.hidden) scanPresences();
        });
    }
}

function observe(entry: PresenceEntry) {
    const userId = entry.user?.id;
    if (!userId || !entry.status) return;

    const timestamp = entry.processedAtTimestamp ?? (entry.status === "offline" ? undefined : Date.now());
    if (timestamp == null) return;

    markPresence(userId, entry.status, timestamp);
}

export function loadMemberLastSeen(): Promise<void> {
    return loaded ??= get<StoredMemberLastSeen>(LAST_SEEN_KEY)
        .then(stored => {
            if (!stored || typeof stored !== "object") return;

            const migrated: MemberLastSeen = {};
            for (const [userId, value] of Object.entries(stored)) {
                if (typeof value === "number") {
                    migrated[userId] = { lastSeen: value };
                } else if (value && typeof value === "object") {
                    migrated[userId] = {
                        lastSeen: value.lastSeen,
                        offlineSince: value.offlineSince
                    };
                }
            }
            times = migrated;
        })
        .catch(() => undefined);
}

export function flushMemberLastSeen(): Promise<void> {
    if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = undefined;
    }
    return set(LAST_SEEN_KEY, times).catch(() => undefined);
}

export function observePresenceUpdates(payload: { updates?: PresenceEntry[]; }) {
    for (const entry of payload.updates ?? []) observe(entry);
}

export function observePresencesReplace(payload: { presences?: PresenceEntry[]; }) {
    for (const entry of payload.presences ?? []) observe(entry);
}

export function observeGuildPresences(payload: { guild?: { presences?: PresenceEntry[]; }; }) {
    for (const entry of payload.guild?.presences ?? []) observe(entry);
}

export function getMemberLastSeen(userId: string): number | undefined {
    return times[userId]?.lastSeen;
}

/** Absolute moment the member was last seen online, when we know it. */
export function getMemberOfflineSince(userId: string): number | undefined {
    const entry = times[userId];
    return entry?.offlineSince ?? entry?.lastSeen;
}

function elapsedLabel(elapsed: number) {
    if (elapsed < MINUTE) return "moins d'une minute";

    const minutes = Math.floor(elapsed / MINUTE);
    if (minutes < 60) return `${minutes} min`;

    const hours = Math.floor(elapsed / HOUR);
    if (hours < 24) return `${hours} h`;

    const days = Math.floor(elapsed / DAY);
    if (days < 7) return `${days} jour${days === 1 ? "" : "s"}`;

    const weeks = Math.floor(elapsed / WEEK);
    if (weeks < 5) return `${weeks} semaine${weeks === 1 ? "" : "s"}`;

    return undefined;
}

/** Full sentence shown on profiles and in tooltips. */
export function formatMemberLastSeen(userId: string, status?: string): string | undefined {
    if (!isMemberOffline(status)) return undefined;

    const since = getMemberOfflineSince(userId);
    if (!since) return "Hors ligne · durée inconnue";

    const label = elapsedLabel(Date.now() - since);
    return label
        ? `Hors ligne depuis ${label}`
        : `Hors ligne depuis le ${new Date(since).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}`;
}

/** Short badge shown in the member list; never empty, so it is always readable. */
export function formatMemberLastSeenCompact(userId: string, status?: string): string | undefined {
    if (!isMemberOffline(status)) return undefined;

    const since = getMemberOfflineSince(userId);
    if (!since) return undefined;

    const elapsed = Date.now() - since;
    if (elapsed < MINUTE) return "à l'instant";
    if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)} min`;
    if (elapsed < DAY) return `${Math.floor(elapsed / HOUR)} h`;
    if (elapsed < WEEK) return `${Math.floor(elapsed / DAY)} j`;
    if (elapsed < 5 * WEEK) return `${Math.floor(elapsed / WEEK)} sem.`;

    return new Date(since).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}

/** Exact date and time, for the tooltip. */
export function formatMemberLastSeenDate(userId: string, status?: string): string | undefined {
    if (!isMemberOffline(status)) return undefined;

    const since = getMemberOfflineSince(userId);
    return since ? new Date(since).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" }) : undefined;
}
