/*
 * Vencord, a Discord client mod
 * Copyright (c) 2025 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useSettings } from "@api/Settings";
import { React, useState } from "@webpack/common";

export function OnlineThemesTab() {
    const settings = useSettings(["themeLinks"]);

    const [themeText, setThemeText] = useState(settings.themeLinks.join("\n"));

    // When the user leaves the online theme textbox, update the settings
    function onBlur() {
        settings.themeLinks = [...new Set(
            themeText
                .trim()
                .split(/\n+/)
                .map(s => s.trim())
                .filter(Boolean)
        )];
    }

    return (
        <>
            <p className="xc-hint">
                Un lien par ligne, qui mène directement au fichier .css. Écris @light ou @dark devant un lien pour ne l'utiliser qu'en thème clair ou sombre.
            </p>
            <textarea
                className="xc-input"
                aria-label="Liens des thèmes"
                value={themeText}
                onChange={event => setThemeText(event.currentTarget.value)}
                placeholder="https://…"
                spellCheck={false}
                onBlur={onBlur}
                rows={8}
            />
        </>
    );
}
