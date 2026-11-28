/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const REGISTRY = join(ROOT, "xcord-users.json");

function readRegistry() {
    const data = JSON.parse(readFileSync(REGISTRY, "utf8"));
    return Array.isArray(data.users) ? data.users.filter(id => typeof id === "string") : [];
}

function writeRegistry(ids) {
    const users = [...new Set(ids.filter(id => /^\d{17,20}$/.test(id)))].sort();
    writeFileSync(REGISTRY, JSON.stringify({ version: 1, users }, null, 4) + "\n", "utf8");
    return users;
}

const [, , action, ...args] = process.argv;

if (action === "list") {
    console.log(readRegistry().join("\n") || "(empty)");
} else if (action === "add" || action === "remove") {
    const ids = args.filter(id => /^\d{17,20}$/.test(id));
    if (!ids.length) {
        console.error("Usage: xcordUsers add|remove <discord-user-id> [ids...]");
        process.exitCode = 1;
    } else {
        const users = readRegistry();
        const next = action === "add"
            ? [...users, ...ids]
            : users.filter(id => !ids.includes(id));
        console.log(writeRegistry(next).join("\n") || "(empty)");
    }
} else {
    console.error("Usage: xcordUsers list|add|remove [ids...]");
    process.exitCode = 1;
}
