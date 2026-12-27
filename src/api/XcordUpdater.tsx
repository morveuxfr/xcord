/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { get as getData, set as setData } from "@api/DataStore";
import { showNotice } from "@api/Notices";
import { showNotification } from "@api/Notifications";
import { Settings } from "@api/Settings";
import type { XcordUpdateStatus } from "@main/xcordUpdater";
import { Logger } from "@utils/Logger";
import { isPhoenix } from "@utils/native";
import { promptToRestart } from "@utils/promptToRestart";
import { React } from "@webpack/common";

const logger = new Logger("xCord:Updater", "#5865f2");
const NOTIFIED_KEY = "xcord-update-notified";
const FIRST_CHECK_DELAY = 10_000;
const CHECK_INTERVAL = 30 * 60 * 1000;

export const XCORD_UPDATE_EVENT = "xcord-update-state";

export interface XcordUpdateState {
    status: XcordUpdateStatus | null;
    checking: boolean;
    installing: boolean;
    /** an update was written to disk, only a restart is missing */
    restartPending: boolean;
    error: string | null;
}

const state: XcordUpdateState = {
    status: null,
    checking: false,
    installing: false,
    restartPending: false,
    error: null
};

let watcherStarted = false;

export function getXcordUpdateState(): XcordUpdateState {
    return { ...state };
}

function emit() {
    window.dispatchEvent(new CustomEvent(XCORD_UPDATE_EVENT));
}

function shortVersion(version: string) {
    return version.replace(/^1\.15\.19-xCord-/, "").replace(/@.*$/, "") || version;
}

function promptRestart(version: string) {
    promptToRestart("relaunch", {
        title: "xCord est à jour",
        subtitle: `La version ${shortVersion(version)} est installée. Redémarre pour l'appliquer.`,
        confirmText: "Redémarrer maintenant",
        cancelText: "Plus tard"
    });
}

/**
 * Downloads the published build over the installed one and asks for a restart.
 * Nothing is reinstalled: only the xCord runtime files are replaced.
 */
export async function installXcordUpdate(): Promise<boolean> {
    if (state.installing) return false;

    if (state.restartPending) {
        promptRestart(state.status?.remoteVersion ?? "");
        return true;
    }

    state.installing = true;
    state.error = null;
    emit();

    void showNotification({
        title: "Mise à jour xCord",
        body: "Installation en cours...",
        color: "#5865F2",
        noPersist: true
    });

    try {
        const result = await VencordNative.xcordUpdater.apply();

        if (!result.ok) {
            state.error = result.error ?? "Mise à jour impossible.";
            void showNotification({
                title: "Mise à jour xCord échouée",
                body: state.error,
                color: "#ed4245",
                permanent: true
            });
            return false;
        }

        state.restartPending = true;
        state.status = state.status && { ...state.status, available: false, restartRequired: true };
        promptRestart(result.version ?? "");
        return true;
    } catch (error) {
        state.error = error instanceof Error ? error.message : String(error);
        logger.error("Failed to install update", error);
        void showNotification({
            title: "Mise à jour xCord échouée",
            body: state.error,
            color: "#ed4245",
            permanent: true
        });
        return false;
    } finally {
        state.installing = false;
        emit();
    }
}

/** Last version the user was already told about, so we only announce each release once. */
async function wasAnnounced(version: string) {
    return (await getData<string>(NOTIFIED_KEY)) === version;
}

function announce(status: XcordUpdateStatus) {
    const version = shortVersion(status.remoteVersion);

    void showNotification({
        title: "Mise à jour xCord disponible",
        body: `Version ${version} prête. Clique pour l'installer, sans réinstaller xCord.`,
        color: "#5865F2",
        permanent: true,
        onClick: () => void installXcordUpdate()
    });

    showNotice({
        message: (
            <div className="xcord-announcement">
                <strong>Mise à jour xCord {version}</strong>
                <div>Elle s'installe depuis le client, aucune réinstallation n'est nécessaire.</div>
            </div>
        ),
        buttonText: "Installer",
        callback: () => void installXcordUpdate()
    });
}

export async function checkXcordUpdate(notify = false): Promise<XcordUpdateStatus | null> {
    if (IS_WEB && !isPhoenix || IS_REPORTER || state.checking) return state.status;

    state.checking = true;
    emit();

    try {
        const status = await VencordNative.xcordUpdater.check();
        state.status = status;
        state.error = status.error ?? null;
        if (status.restartRequired) state.restartPending = true;

        if (notify && status.available && !await wasAnnounced(status.remoteVersion)) {
            await setData(NOTIFIED_KEY, status.remoteVersion);
            if (Settings.xcordAutoUpdate) void installXcordUpdate();
            else announce(status);
        }

        return status;
    } catch (error) {
        state.error = error instanceof Error ? error.message : String(error);
        logger.error("Failed to check for updates", error);
        return state.status;
    } finally {
        state.checking = false;
        emit();
    }
}

export function startXcordUpdateWatcher() {
    if (watcherStarted || IS_WEB && !isPhoenix || IS_REPORTER) return;
    watcherStarted = true;

    const run = () => {
        if (!Settings.xcordUpdateCheck) return;
        void checkXcordUpdate(true);
    };

    setTimeout(run, FIRST_CHECK_DELAY);
    setInterval(run, CHECK_INTERVAL);
}
