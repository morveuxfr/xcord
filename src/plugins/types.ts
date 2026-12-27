/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Patch } from "@utils/types";

export type PluginCategory = "messages" | "members" | "privacy" | "interface" | "widgets" | "xcord";

export type PluginSettingDef =
    | { type: "boolean"; label: string; description?: string; default: boolean; }
    | { type: "number"; label: string; description?: string; default: number; min?: number; max?: number; }
    | { type: "string"; label: string; description?: string; default: string; placeholder?: string; }
    | { type: "color"; label: string; description?: string; default: string; }
    | { type: "select"; label: string; description?: string; default: string; options: Array<{ label: string; value: string; }>; }
    /** A button. Stores nothing. */
    | { type: "action"; label: string; description?: string; button: string; default: undefined; onClick(): void; };

export type PluginSettingsDef = Record<string, PluginSettingDef>;

export interface PluginDefinition {
    name: string;
    /** Shown to the user instead of `name`, which is the key settings are saved under. */
    title?: string;
    description: string;
    category: PluginCategory;
    /** Enabled on a fresh install, and for anyone who has never touched the switch. */
    enabledByDefault?: boolean;
    /** Set this when the plugin cannot be wired up or torn down while Discord runs. */
    restartNeeded?: boolean;
    settings?: PluginSettingsDef;
    patches?: Array<Omit<Patch, "plugin">>;
    /** Called before Discord's own scripts run. Only for a plugin with patches. */
    beforeDiscord?(): void;
    start?(): void;
    stop?(): void;
    /** Called after one of this plugin's settings is changed from the Plugins page. */
    onSettingChange?(key: string): void;
}

/**
 * Declares a plugin. Only gives the definition a type; register it in the list
 * in `src/plugins/index.ts` for it to load.
 */
export function definePlugin<T extends PluginDefinition>(definition: T) {
    return definition;
}
