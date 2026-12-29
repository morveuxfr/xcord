/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { get as getData, set as setData } from "@api/DataStore";
import { Settings } from "@api/Settings";
import { Logger } from "@utils/Logger";
import { useEffect, useState } from "@webpack/common";

const logger = new Logger("Vyx:News", "#5865f2");
const READ_KEY = "xcord-news-read";
const MAX_READ = 200;
const REFRESH_DELAY = 30 * 60 * 1000;

/** Edited by hand on GitHub: one "## Title 29/12/2026" per announcement, its text below, the newest first. */
const REPO_FILES = "https://raw.githubusercontent.com/morveuxfr/xcord/main/";
const NEWS_URL = `${REPO_FILES}ANNONCES.md`;
export const NEWS_PAGE = "https://github.com/morveuxfr/xcord/blob/main/ANNONCES.md";

export interface NewsItem {
    id: string;
    title: string;
    date?: string;
    body: string;
}

export interface NewsImage {
    url: string;
    alt: string;
    width?: number;
}

interface NewsState {
    items: NewsItem[];
    read: string[];
    status: "loading" | "ready" | "error";
}

let state: NewsState = { items: [], read: [], status: "loading" };
let started = false;
const listeners = new Set<() => void>();

function update(patch: Partial<NewsState>) {
    state = { ...state, ...patch };
    listeners.forEach(listener => listener());
}

export function parseNews(markdown: string): NewsItem[] {
    const sections = markdown.replace(/\r\n?/g, "\n").replace(/<!--[\s\S]*?-->/g, "").split(/^##[ \t]+/m).slice(1);

    return sections.map(section => {
        const [heading, ...lines] = section.split("\n");
        const [, title, date] = /^(.*?)(?:[\s(–—-]*(\d{1,2}\/\d{1,2}\/\d{4})\)?)?\s*$/.exec(heading)!;
        return { id: heading.trim(), title: title.trim() || "Annonce", date, body: lines.join("\n").trim() };
    }).filter(item => item.id);
}

/** ![description](address), or the <img> tag GitHub writes when a picture is dropped in its editor */
const IMAGE = /!\[([^\]\n]*)\]\(([^\s)]+)\)|<img\b[^>]*>/g;

function toImage([source, alt, address]: RegExpMatchArray): NewsImage | null {
    const attribute = (name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(source)?.[1];
    // An address without a host is a file of the repository, as on GitHub.
    const url = URL.parse(address ?? attribute("src") ?? "", REPO_FILES);
    return url?.protocol === "https:" ? { url: url.href, alt: alt ?? attribute("alt") ?? "", width: Number(attribute("width")) || undefined } : null;
}

/** Discord's parser knows no pictures: cut the text around them. */
export function splitImages(body: string): Array<string | NewsImage> {
    const parts: Array<string | NewsImage> = [];
    let end = 0;

    for (const match of body.matchAll(IMAGE)) {
        const image = toImage(match);
        if (!image) continue;
        parts.push(body.slice(end, match.index).trim(), image);
        end = match.index + match[0].length;
    }

    return [...parts, body.slice(end).trim()].filter(part => part !== "");
}

export async function refreshNews() {
    try {
        const res = await fetch(NEWS_URL, { cache: "no-store" });
        // The file does not exist until the first announcement.
        if (!res.ok && res.status !== 404) throw new Error(`HTTP ${res.status}`);
        update({ items: res.ok ? parseNews(await res.text()) : [], status: "ready" });
    } catch (error) {
        logger.error("Failed to load announcements", error);
        update({ status: "error" });
    }
}

export function markNewsRead() {
    const ids = state.items.map(item => item.id);
    if (ids.every(id => state.read.includes(id))) return;

    const read = [...new Set([...state.read, ...ids])].slice(-MAX_READ);
    update({ read });
    void setData(READ_KEY, read);
}

async function start() {
    if (started) return;
    started = true;

    const read = await getData<string[]>(READ_KEY).catch(() => undefined);
    if (Array.isArray(read)) update({ read });

    const refresh = () => { if (Settings.announcementsEnabled) void refreshNews(); };
    refresh();
    setInterval(refresh, REFRESH_DELAY);
}

export function useNews() {
    const [value, setValue] = useState(state);

    useEffect(() => {
        const listener = () => setValue(state);
        listeners.add(listener);
        listener();
        void start();
        return () => void listeners.delete(listener);
    }, []);

    return value;
}
