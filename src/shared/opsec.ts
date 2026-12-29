/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

const TRACKING_PARAMS = new Set([
    "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "utm_id",
    "gclid", "gclsrc", "dclid", "fbclid", "msclkid", "twclid", "igshid", "mc_cid",
    "mc_eid", "vero_id", "oly_enc_id", "yclid", "_ga", "_gl"
]);

const TRACKER_HOSTS = [
    "google-analytics.com", "googletagmanager.com", "doubleclick.net", "googleadservices.com",
    "facebook.net", "connect.facebook.net", "pixel.quantserve.com", "quantserve.com",
    "scorecardresearch.com", "hotjar.com", "segment.com", "segment.io", "mixpanel.com",
    "amplitude.com", "bat.bing.com", "clarity.ms", "analytics.tiktok.com", "snapchat.com",
    "sc-static.net", "taboola.com", "outbrain.com", "sentry.io", "sentry-cdn.com",
    "browser-intake-datadoghq.com", "datadoghq-browser-agent.com"
];

const TRACKER_PATHS = [
    { host: "facebook.com", prefix: "/tr" },
    { host: "tiktok.com", prefix: "/analytics" },
    { host: "discord.com", prefix: "/api/v9/science" },
    { host: "discord.com", prefix: "/api/v9/metrics" },
    { host: "discord.com", prefix: "/api/v9/analytics" }
];

/** Same targets as isTrackerUrl, for Electron to filter requests by itself. */
export const TRACKER_PATTERNS = [
    ...TRACKER_HOSTS.map(host => `*://*.${host}/*`),
    ...TRACKER_PATHS.map(({ host, prefix }) => `*://*.${host}${prefix}*`)
];

/** Addresses that stripTrackingFromUrl would change. */
export const TRACKING_PARAM_PATTERNS = [...TRACKING_PARAMS].map(param => `*://*/*${param}=*`);

export const SAFE_PROTOCOLS = new Set([
    "http:", "https:", "mailto:", "tel:", "discord:",
    "steam:", "spotify:", "com.epicgames.launcher:", "tidal:", "itunes:"
]);

const DISCORD_HOSTS = [
    "discord.com", "discord.gg", "discordapp.com", "discordapp.net",
    "media.discordapp.net", "discordstatus.com"
];

const DANGEROUS_EXTENSIONS = new Set([
    ".exe", ".scr", ".bat", ".cmd", ".com", ".msi", ".msp", ".hta", ".js", ".jse",
    ".vbs", ".vbe", ".ps1", ".psm1", ".reg", ".jar", ".app", ".dmg", ".pkg", ".sh",
    ".bash", ".zsh", ".apk", ".deb", ".rpm", ".lnk", ".pif", ".cpl", ".msc"
]);

const LOOKALIKES: Record<string, string> = {
    "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "х": "x", "у": "y", "і": "i",
    "ѕ": "s", "һ": "h", "ԁ": "d", "ո": "n", "μ": "m", "κ": "k", "ο": "o",
    "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b"
};

function parseUrl(raw: string) {
    try {
        return new URL(raw);
    } catch {
        return null;
    }
}

function normalizeHost(host: string) {
    return host
        .toLowerCase()
        .replace(/[а-яіїѕһԁոμκο0371458]/gi, char => LOOKALIKES[char.toLowerCase()] ?? char);
}

function isOfficialDiscordHost(host: string) {
    return DISCORD_HOSTS.some(allowed => host === allowed || host.endsWith("." + allowed));
}

export function stripTrackingFromUrl(raw: string) {
    const url = parseUrl(raw);
    if (!url || (url.protocol !== "http:" && url.protocol !== "https:")) return raw;

    let changed = false;
    for (const key of TRACKING_PARAMS) {
        if (url.searchParams.has(key)) {
            url.searchParams.delete(key);
            changed = true;
        }
    }

    return changed ? url.toString() : raw;
}

export function sanitizePastedText(text: string) {
    const cleaned = text
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u061C\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g, "")
        .replace(/https?:\/\/[^\s<>"',;]+/gi, token => {
            const trailing = token.match(/[)\].,!?;:]+$/)?.[0] ?? "";
            const url = trailing ? token.slice(0, -trailing.length) : token;
            return stripTrackingFromUrl(url) + trailing;
        });

    return { text: cleaned, changed: cleaned !== text };
}

export function isDangerousFileName(name: string) {
    const base = name.normalize("NFKC").split(/[\\/]/).pop() ?? name;
    const lower = base.trim().replace(/[. ]+$/, "").toLowerCase();
    return [...DANGEROUS_EXTENSIONS].some(extension => lower.endsWith(extension));
}

export function isTrackerUrl(raw: string) {
    const url = parseUrl(raw);
    if (!url) return false;

    const host = url.hostname.toLowerCase();
    if (TRACKER_HOSTS.some(tracker => host === tracker || host.endsWith("." + tracker))) return true;
    return TRACKER_PATHS.some(({ host: trackerHost, prefix }) =>
        (host === trackerHost || host.endsWith("." + trackerHost)) && url.pathname.toLowerCase().startsWith(prefix)
    );
}

export function isSuspiciousUrl(raw: string) {
    const url = parseUrl(raw);
    if (!url) return true;
    if (!SAFE_PROTOCOLS.has(url.protocol)) return true;
    if (url.username || url.password) return true;
    if (isTrackerUrl(raw)) return true;
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;

    const host = normalizeHost(url.hostname);
    if (host.includes("discord") && !isOfficialDiscordHost(host)) return true;

    return false;
}

export function redactSensitive(text: string) {
    return text
        .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[EMAIL]")
        .replace(/\b[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{27,}(?=$|[^A-Za-z0-9_-])/g, "[TOKEN]")
        .replace(/\b(?:sk|pk|api|bot)_[A-Za-z0-9_-]{16,}(?=$|[^A-Za-z0-9_-])/gi, "[KEY]")
        .replace(/\b(?:\+33|0)[1-9](?:[ .-]?\d{2}){4}\b/g, "[PHONE]");
}
