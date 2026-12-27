/*
 * Vencord, a Discord client mod
 * Copyright (c) 2025 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";
import "./plugins/plugins.css";
import "./xcord-ui.css";

export * from "./BaseTab";
export { default as PatchHelperTab } from "./patchHelper";
export { default as PluginsTab } from "./plugins/index";
export { default as BackupAndRestoreTab } from "./sync/BackupAndRestoreTab";
export { default as CloudTab } from "./sync/CloudTab";
export { default as ThemesTab } from "./themes";
export { default as ToolsTab } from "./tools";
export { default as MaintenanceTab } from "./update";
export { default as UpdaterTab } from "./updater";
export { default as VencordTab } from "./vencord";
export { default as XCordTab } from "./xcord";
