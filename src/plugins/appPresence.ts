/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePlugin } from "./types";

export default definePlugin({
    name: "AppPresence",
    title: "Affiché comme application",
    description: "Les autres te voient sur ordinateur, et plus sur navigateur. xCord se présente à Discord comme son application officielle : ses règles ne le prévoient pas, active-le en connaissance de cause.",
    category: "xcord",

    beforeDiscord() {
        // At startup, Discord connects once from a script that patches cannot reach.
        // Without that early socket, it uses its normal connection, patched below.
        Object.defineProperty(window, "_ws", {
            configurable: true,
            get: () => null,
            set: early => early?.ws?.close()
        });
    },

    patches: [{
        find: '"handleIdentify called"',
        replacement: {
            match: /(?<=properties:\{\.\.\.\i\.default\.getSuperProperties\(\),)/,
            replace: 'browser:"Discord Client",'
        }
    }]
});
