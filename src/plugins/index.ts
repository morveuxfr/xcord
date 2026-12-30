/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { isSafeMode } from "@api/SafeMode";
import { Settings } from "@api/Settings";
import { Logger } from "@utils/Logger";
import { canonicalizeFind, canonicalizeReplacement } from "@utils/patches";
import { patches } from "@webpack/patcher";

import accentColor from "./accentColor";
import appPresence from "./appPresence";
import autoBlur from "./autoBlur";
import backOnline from "./backOnline";
import biggerAvatars from "./biggerAvatars";
import clearUrls from "./clearUrls";
import commandPalette from "./commandPalette";
import contextMenuApi from "./contextMenuApi";
import doubleClick from "./doubleClick";
import emojiCopy from "./emojiCopy";
import focusMode from "./focusMode";
import glass from "./glass";
import imageZoom from "./imageZoom";
import keywordRadar from "./keywordRadar";
import messageLogger from "./messageLogger";
import pinDms from "./pinDms";
import platformIndicator from "./platformIndicator";
import reminders from "./reminders";
import showMeYourName from "./showMeYourName";
import spotifyPlayer from "./spotifyPlayer";
import translate from "./translate";
import type { PluginDefinition } from "./types";
import typingIndicator from "./typingIndicator";
import userNotes from "./userNotes";
import viewRaw from "./viewRaw";
import volumeBooster from "./volumeBooster";
import wallpaper from "./wallpaper";
import dmSidePanel from "./widgets/dmSidePanel";
import eventCard from "./widgets/eventCard";
import friendsCard from "./widgets/friendsCard";
import gameCard from "./widgets/gameCard";
import hoverCard from "./widgets/hoverCard";
import lastDmCard from "./widgets/lastDmCard";
import notesCard from "./widgets/notesCard";
import quickDock from "./widgets/quickDock";
import readingBar from "./widgets/readingBar";
import reminderCard from "./widgets/reminderCard";
import spotifyLinks from "./widgets/spotifyLinks";
import streamCard from "./widgets/streamCard";
import timerCard from "./widgets/timerCard";
import voiceCard from "./widgets/voiceCard";

export * from "./types";

const logger = new Logger("Vyx:Plugins", "#5865f2");

const definitions: PluginDefinition[] = [
    contextMenuApi,
    platformIndicator,
    viewRaw,
    biggerAvatars,
    userNotes,
    doubleClick,
    messageLogger,
    clearUrls,
    keywordRadar,
    reminders,
    emojiCopy,
    backOnline,
    spotifyPlayer,
    translate,
    volumeBooster,
    showMeYourName,
    imageZoom,
    typingIndicator,
    pinDms,
    autoBlur,
    wallpaper,
    glass,
    accentColor,
    focusMode,
    dmSidePanel,
    voiceCard,
    streamCard,
    lastDmCard,
    friendsCard,
    reminderCard,
    eventCard,
    timerCard,
    notesCard,
    gameCard,
    quickDock,
    hoverCard,
    spotifyLinks,
    readingBar,
    commandPalette,
    // The official client already is the application.
    ...IS_WEB ? [appPresence] : []
];

export const plugins: Record<string, PluginDefinition> = Object.fromEntries(
    definitions.map(definition => [definition.name, definition])
);

const started = new Set<string>();
/** Plugins whose start() threw in this session. */
export const failedPlugins = new Set<string>();

// Patches have to be in place before Discord's modules load, so a plugin that carries
// them can only change state across a restart.
(window as any).xCordPlugins = plugins;

export function isPluginEnabled(name: string) {
    const definition = plugins[name];
    if (!definition) return false;

    return Settings.plugins[name]?.enabled ?? definition.enabledByDefault ?? false;
}

export function pluginSettings<T extends Record<string, any> = Record<string, any>>(name: string): T {
    const defaults = plugins[name]?.settings ?? {};

    return new Proxy({} as T, {
        get: (_target, key: string) => Settings.plugins[name]?.[key] ?? defaults[key]?.default,
        set: (_target, key: string, value) => {
            const stored = Settings.plugins[name] ?? (Settings.plugins[name] = { enabled: isPluginEnabled(name) });
            stored[key] = value;
            return true;
        },
        has: (_target, key: string) => key in defaults
    });
}

function startPlugin(definition: PluginDefinition) {
    if (started.has(definition.name)) return;

    try {
        definition.start?.();
        started.add(definition.name);
        failedPlugins.delete(definition.name);
    } catch (error) {
        failedPlugins.add(definition.name);
        logger.error(`${definition.name} n'a pas démarré`, error);
    }
}

function stopPlugin(definition: PluginDefinition) {
    if (!started.has(definition.name)) return;

    try {
        definition.stop?.();
    } catch (error) {
        logger.error(`${definition.name} ne s'est pas arrêté proprement`, error);
    }

    started.delete(definition.name);
}

export function setPluginEnabled(name: string, enabled: boolean) {
    const definition = plugins[name];
    if (!definition) return;

    const stored = Settings.plugins[name] ?? (Settings.plugins[name] = { enabled });
    stored.enabled = enabled;

    if (definition.restartNeeded || definition.patches?.length) return;

    if (isSafeMode) return;
    if (enabled) startPlugin(definition);
    else stopPlugin(definition);
}

export function isPluginRunning(name: string) {
    return started.has(name);
}

for (const definition of definitions) {
    if (isSafeMode || !definition.patches?.length || !isPluginEnabled(definition.name)) continue;

    definition.beforeDiscord?.();

    for (const patch of definition.patches) {
        const replacement = Array.isArray(patch.replacement) ? patch.replacement : [patch.replacement];
        for (const entry of replacement) canonicalizeReplacement(entry, `window.xCordPlugins[${JSON.stringify(definition.name)}]`);

        const registered = { ...patch, replacement, plugin: definition.name };
        canonicalizeFind(registered);
        patches.push(registered);
    }
}

export function startAllPlugins() {
    if (isSafeMode) return;

    for (const definition of definitions) {
        if (isPluginEnabled(definition.name)) startPlugin(definition);
    }
}
