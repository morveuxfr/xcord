/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { SettingsTab, wrapTab } from "@components/settings/tabs/BaseTab";
import { UpdatePanel } from "@components/settings/tabs/xcord/UpdatePanel";
import { React } from "@webpack/common";

function UpdateTab() {
    return (
        <SettingsTab>
            <UpdatePanel />
        </SettingsTab>
    );
}

export default wrapTab(UpdateTab, "Update");
