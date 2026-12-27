/*!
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

// DO NOT REMOVE UNLESS YOU WISH TO FACE THE WRATH OF THE CIRCULAR DEPENDENCY DEMON!!!!!!!
import "./xcordCore";
import "./fixWeirdAppRegionBug.css";
import "./xcord-brand.css";

import nativeTitleBarStyles from "./nativeTitleBar.css?managed";

export * as Api from "./api";
export * as Components from "./components";
export * as Util from "./utils";
export * as Updater from "./utils/updater";
export * as Webpack from "./webpack";
export * as WebpackPatcher from "./webpack/patchWebpack";
export { PlainSettings, Settings };

import { enableStyle, initStyles } from "@api/Styles";
import { openSettingsTabModal, UpdaterTab } from "@components/settings";

import { checkAnnouncements } from "./api/Announcements";
import { startAutoBackup } from "./api/AutoBackup";
import { NotificationData, showNotification } from "./api/Notifications";
import { PlainSettings, Settings } from "./api/Settings";
import { startXcordUpdateWatcher } from "./api/XcordUpdater";
import { startAllPlugins } from "./plugins";
import { relaunch } from "./utils/native";
import { checkForUpdates, update, UpdateLogger } from "./utils/updater";
import { onceReady } from "./webpack";

if (IS_REPORTER) {
    require("./debug/runReporter");
}

let notifiedForUpdatesThisSession = false;

async function runUpdateCheck() {
    if (IS_UPDATER_DISABLED) return;

    const notify = (data: NotificationData) => {
        if (notifiedForUpdatesThisSession) return;
        notifiedForUpdatesThisSession = true;

        setTimeout(() => showNotification({
            permanent: true,
            noPersist: true,
            ...data
        }), 10_000);
    };

    try {
        const isOutdated = await checkForUpdates();
        if (!isOutdated) return;

        if (Settings.autoUpdate) {
            await update();
            if (Settings.autoUpdateNotification) {
                notify({
                    title: "xCord has been updated!",
                    body: "Click here to restart",
                    onClick: relaunch
                });
            }
            return;
        }

        notify({
            title: "A xCord update is available!",
            body: "Click here to view the update",
            onClick: () => openSettingsTabModal(UpdaterTab!)
        });
    } catch (err) {
        UpdateLogger.error("Failed to check for updates", err);
    }
}

// Le réseau et les vérifications ne bloquent pas l'affichage : tout part après le
// démarrage pour que Discord devienne utilisable plus vite.
const STARTUP_DELAY = 4000;

async function init() {
    await onceReady;

    startAllPlugins();

    setTimeout(() => {
        void checkAnnouncements();

        startXcordUpdateWatcher();
        startAutoBackup();

        if (!IS_WEB && !IS_UPDATER_DISABLED) {
            runUpdateCheck();

            // this tends to get really annoying, so only do this if the user has auto-update without notification enabled
            if (Settings.autoUpdate && !Settings.autoUpdateNotification) {
                setInterval(runUpdateCheck, 1000 * 60 * 30); // 30 minutes
            }
        }
    }, STARTUP_DELAY);
}

initStyles();
init();

document.addEventListener("DOMContentLoaded", () => {
    if (IS_DISCORD_DESKTOP && Settings.nativeTitleBar) {
        enableStyle(nativeTitleBarStyles);
    }
}, { once: true });
