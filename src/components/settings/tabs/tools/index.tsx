/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { SettingsTab, wrapTab } from "@components/settings/tabs/BaseTab";
import { RestartNotice } from "@components/settings/tabs/plugins";
import { React } from "@webpack/common";

import { ProfilesSection } from "./ProfilesSection";
import { QuickRepliesSection } from "./QuickRepliesSection";
import { RemindersSection } from "./RemindersSection";

function ToolsTab() {
    return (
        <SettingsTab>
            <div className="xc-page">
                <RestartNotice />
                <ProfilesSection />
                <QuickRepliesSection />
                <RemindersSection />
            </div>
        </SettingsTab>
    );
}

export default wrapTab(ToolsTab, "Outils");
