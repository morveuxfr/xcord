/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Settings } from "@api/Settings";
import { Logger } from "@utils/Logger";
import { canonicalizeFind, canonicalizeReplacement } from "@utils/patches";
import { patches } from "@webpack/patcher";

import backOnline from "./backOnline";
import biggerAvatars from "./biggerAvatars";
import clearUrls from "./clearUrls";
import keywordRadar from "./keywordRadar";
import lastSeen from "./lastSeen";
import platformIndicator from "./platformIndicator";
import type { PluginDefinition } from "./types";
import userNotes from "./userNotes";
import viewRaw from "./viewRaw";

export * from "./types";

const logger = new Logger("xCord:Plugins", "#5865f2");

const definitions: PluginDefinition[] = [
    platformIndicator,
    lastSeen,
    viewRaw,
    biggerAvatars,
    userNotes,
    clearUrls,
    keywordRadar,
    backOnline
];

export const plugins: Record<string, PluginDefinition> = Object.fromEntries(
    definitions.map(definition => [definition.name, definition])
);

const started = new Set<string>();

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
    } catch (error) {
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

    if (enabled) startPlugin(definition);
    else stopPlugin(definition);
}

export function isPluginRunning(name: string) {
    return started.has(name);
}

for (const definition of definitions) {
    if (!definition.patches?.length || !isPluginEnabled(definition.name)) continue;

    for (const patch of definition.patches) {
        const replacement = Array.isArray(patch.replacement) ? patch.replacement : [patch.replacement];
        for (const entry of replacement) canonicalizeReplacement(entry, `window.xCordPlugins[${JSON.stringify(definition.name)}]`);

        const registered = { ...patch, replacement, plugin: definition.name };
        canonicalizeFind(registered);
        patches.push(registered);
    }
}

export function startAllPlugins() {
    for (const definition of definitions) {
        if (isPluginEnabled(definition.name)) startPlugin(definition);
    }
}
