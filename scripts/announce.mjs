#!/usr/bin/node
/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// @ts-check

import { existsSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUTPUT = join(ROOT, "announcements.json");

/**
 * @typedef {{ id: string, title: string, body: string, url?: string, buttonText?: string }} Announcement
 */

/** @returns {Announcement[]} */
function load() {
    if (!existsSync(OUTPUT)) return [];

    try {
        const parsed = JSON.parse(readFileSync(OUTPUT, "utf8"));
        return Array.isArray(parsed?.messages) ? parsed.messages : [];
    } catch {
        throw new Error(`${OUTPUT} est invalide. Corrige ou supprime le fichier.`);
    }
}

/** @param {Announcement[]} messages */
function save(messages) {
    const payload = {
        version: 1,
        messages: messages.slice(-100)
    };
    writeFileSync(OUTPUT, JSON.stringify(payload, null, 4) + "\n", "utf8");
}

const args = process.argv.slice(2);
const [id, title, body, url, buttonText] = args;

if (args[0] === "clear") {
    save([]);
    console.log(`[xCord] Messages cleared in ${OUTPUT}`);
    process.exit(0);
}

if (!id || !title || !body) {
    console.error("Usage: node scripts/announce.mjs <id> <title> <body> [https-url] [button-text]");
    console.error("       node scripts/announce.mjs clear");
    process.exit(1);
}

if (url) {
    try {
        if (new URL(url).protocol !== "https:") throw new Error();
    } catch {
        console.error("L’URL doit être en HTTPS.");
        process.exit(1);
    }
}

/** @type {Announcement} */
const announcement = {
    id,
    title,
    body,
    buttonText: buttonText || "OK"
};
if (url) announcement.url = url;

const messages = load().filter(message => message.id !== id);
messages.push(announcement);
save(messages);

console.log(`[xCord] Message "${id}" written to ${OUTPUT}`);
console.log("[xCord] Host this file on HTTPS and point xCord > Messages to its URL.");
