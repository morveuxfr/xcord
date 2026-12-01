/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { gitHash } from "@shared/vencordUserAgent";
import { app, BaseWindow, BrowserWindow, dialog, Menu, MenuItemConstructorOptions, shell } from "electron";
import aboutHtml from "file://about.html?minify";

import { SETTINGS_DIR, THEMES_DIR } from "./utils/constants";
import { applyXcordUpdate, checkXcordUpdate } from "./xcordUpdater";

const isTrayMenu = (template: MenuItemConstructorOptions[]) =>
    template.at(-1)?.role === "quit";

let aboutWindow: BrowserWindow | null = null;

function openAboutWindow() {
    if (aboutWindow) {
        aboutWindow.focus();
        return;
    }

    aboutWindow = new BrowserWindow({
        center: true,
        autoHideMenuBar: true,
        height: 525,
        width: 900
    });

    aboutWindow.webContents.setWindowOpenHandler(({ url }) => {
        shell.openExternal(url);
        return { action: "deny" };
    });

    aboutWindow.webContents.on("will-navigate", (e, url) => {
        e.preventDefault();
        shell.openExternal(url);
    });

    const aboutParams = aboutHtml
        .replaceAll("{{VERSION}}", VERSION)
        .replaceAll("{{GIT_HASH}}", gitHash); // change to gitHashShort if/when its added
    const base64Html = Buffer.from(aboutParams).toString("base64");
    aboutWindow.loadURL(`data:text/html;base64,${base64Html}`);
    aboutWindow.on("closed", () => {
        aboutWindow = null;
    });
}

const notify = (window: BaseWindow | undefined, title: string, message: string) =>
    window && !window.isDestroyed()
        ? dialog.showMessageBox(window, { title, message })
        : dialog.showMessageBox({ title, message });

let isUpdating = false;

function createXcordMenuItems(): MenuItemConstructorOptions[] {
    return [
        { type: "separator" },
        {
            id: "xcord",
            label: "xCord",
            submenu: [
                {
                    label: "À propos de xCord",
                    click: () => openAboutWindow()
                },
                {
                    label: "Mettre à jour xCord",
                    async click(_item, window) {
                        if (isUpdating) return;
                        isUpdating = true;

                        try {
                            const status = await checkXcordUpdate();
                            if (status.error && !status.available) {
                                return notify(window, "Mise à jour xCord", status.error);
                            }
                            if (!status.available && !status.restartRequired) {
                                return notify(window, "Aucune mise à jour", "xCord est déjà à jour.");
                            }

                            if (status.available) {
                                const result = await applyXcordUpdate();
                                if (!result.ok) {
                                    return notify(window, "Mise à jour échouée", result.error ?? "La mise à jour n'a pas pu être appliquée.");
                                }
                            }

                            await notify(window, "Mise à jour installée", "xCord redémarre pour appliquer la mise à jour.");
                            app.relaunch();
                            app.exit();
                        } catch (error) {
                            notify(window, "Erreur de mise à jour", String(error));
                        } finally {
                            isUpdating = false;
                        }
                    }
                },
                { type: "separator" },
                {
                    label: "Ouvrir le dossier de configuration",
                    click: () => shell.openPath(SETTINGS_DIR)
                },
                {
                    label: "Ouvrir le dossier des thèmes",
                    click: () => shell.openPath(THEMES_DIR)
                }
            ]
        }
    ];
}

export function patchTrayMenu(): void {
    const originalBuildFromTemplate = Menu.buildFromTemplate;

    Menu.buildFromTemplate = function (template: MenuItemConstructorOptions[]) {
        if (isTrayMenu(template) && !template.some(item => item.id === "xcord")) {
            const separatorIndex = template.findIndex(item => item.type === "separator");
            const insertIndex = separatorIndex !== -1 ? separatorIndex : template.length - 1;
            template.splice(insertIndex, 0, ...createXcordMenuItems());
        }

        return originalBuildFromTemplate.call(this, template);
    };
}
