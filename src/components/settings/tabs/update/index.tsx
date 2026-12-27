/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { SettingsTab, wrapTab } from "@components/settings/tabs/BaseTab";
import { DiagnosticPanel } from "@components/settings/tabs/diagnostic";
import { UpdatePanel } from "@components/settings/tabs/xcord/UpdatePanel";
import { Segmented } from "@components/xcord/ui";
import { React, useState } from "@webpack/common";

function MaintenanceTab() {
    const [view, setView] = useState<"update" | "diagnostic">("update");

    return (
        <SettingsTab>
            <div className="xc-page">
                <Segmented
                    label="Maintenance"
                    options={[{ id: "update", label: "Mises à jour" }, { id: "diagnostic", label: "Diagnostic" }]}
                    value={view}
                    onChange={setView}
                />
                {view === "update" ? <UpdatePanel /> : <DiagnosticPanel />}
            </div>
        </SettingsTab>
    );
}

export default wrapTab(MaintenanceTab, "Maintenance");
