/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Settings } from "@api/Settings";
import { isPluginEnabled, isPluginRunning, plugins, setPluginEnabled } from "@plugins/index";
import { promptToRestart } from "@utils/promptToRestart";
import { showToast } from "@webpack/common";

export interface PluginProfile {
    id: string;
    name: string;
    /** Every plugin that is on in this profile. The others are off. */
    plugins: string[];
}

// The context menu plugin carries the other plugins' menus: a profile never turns it off.
// Widgets stay as they are too, or a profile saved before they existed would remove them all.
const switchable = () => Object.values(plugins).filter(plugin => plugin.category !== "xcord" && plugin.category !== "widgets").map(plugin => plugin.name);

export const enabledPlugins = () => switchable().filter(isPluginEnabled);
export const needsRestart = (name: string) => isPluginEnabled(name) !== isPluginRunning(name);

export function saveProfile(profile: PluginProfile) {
    const current = Settings.xcordProfiles;
    Settings.xcordProfiles = current.some(entry => entry.id === profile.id)
        ? current.map(entry => entry.id === profile.id ? profile : entry)
        : [...current, profile];
}

export function deleteProfile(id: string) {
    Settings.xcordProfiles = Settings.xcordProfiles.filter(entry => entry.id !== id);
}

export function isProfileActive(profile: PluginProfile) {
    return switchable().every(name => isPluginEnabled(name) === profile.plugins.includes(name));
}

export function applyProfile(profile: PluginProfile) {
    const changed = switchable().filter(name => isPluginEnabled(name) !== profile.plugins.includes(name));
    for (const name of changed) setPluginEnabled(name, profile.plugins.includes(name));

    showToast({ text: `Profil « ${profile.name} » activé`, variant: "success" });
    if (changed.some(needsRestart)) {
        promptToRestart(IS_WEB ? "reload" : "relaunch", {
            title: "Redémarrage requis",
            subtitle: "Certains plugins de ce profil ne changent qu'après un redémarrage.",
            confirmText: "Redémarrer",
            cancelText: "Plus tard"
        });
    }
}
