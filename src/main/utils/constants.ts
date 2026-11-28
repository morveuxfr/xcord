/*
 * Vencord, a modification for Discord's desktop app
 * Copyright (c) 2022 Vendicated and contributors
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
*/

import { SAFE_PROTOCOLS } from "@shared/opsec";
import { app } from "electron";
import { existsSync, mkdirSync, renameSync } from "fs";
import { dirname, join } from "path";

const CONFIGURED_DATA_DIR = process.env.XCORD_USER_DATA_DIR ?? process.env.VENCORD_USER_DATA_DIR;
const LEGACY_DATA_DIR = process.env.DISCORD_USER_DATA_DIR
    ? join(process.env.DISCORD_USER_DATA_DIR, "..", "VencordData")
    : join(app.getPath("userData"), "..", "Vencord");

export const DATA_DIR = CONFIGURED_DATA_DIR ?? (
    process.env.DISCORD_USER_DATA_DIR
        ? join(process.env.DISCORD_USER_DATA_DIR, "..", "xCordData")
        : join(app.getPath("userData"), "..", "xCord")
);

if (!CONFIGURED_DATA_DIR && LEGACY_DATA_DIR !== DATA_DIR && existsSync(LEGACY_DATA_DIR) && !existsSync(DATA_DIR)) {
    mkdirSync(dirname(DATA_DIR), { recursive: true });
    renameSync(LEGACY_DATA_DIR, DATA_DIR);
}
export const SETTINGS_DIR = join(DATA_DIR, "settings");
export const THEMES_DIR = join(DATA_DIR, "themes");
export const QUICK_CSS_PATH = join(SETTINGS_DIR, "quickCss.css");
export const SETTINGS_FILE = join(SETTINGS_DIR, "settings.json");
export const NATIVE_SETTINGS_FILE = join(SETTINGS_DIR, "native-settings.json");
export const ALLOWED_PROTOCOLS = [...SAFE_PROTOCOLS];

export const IS_VANILLA = /* @__PURE__ */ process.argv.includes("--vanilla");
