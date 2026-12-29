/*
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

import "./styles.css";

import { useSettings } from "@api/Settings";
import { Button } from "@components/Button";
import { Link } from "@components/Link";
import { SettingsTab, wrapTab } from "@components/settings/tabs/BaseTab";
import { PluginFields } from "@components/settings/tabs/plugins/PluginSettings";
import { Row, Rows, Section, Segmented, SwitchRow } from "@components/xcord/ui";
import { isPluginEnabled, plugins, setPluginEnabled } from "@plugins/index";
import { getStylusWebStoreUrl } from "@utils/web";
import { React, useState } from "@webpack/common";

import { CspErrorCard } from "./CspErrorCard";
import { LocalThemesTab } from "./LocalThemesTab";
import { OnlineThemesTab } from "./OnlineThemesTab";

const STYLE_PLUGINS = ["Glass", "AccentColor", "Wallpaper"];

function StyleSection() {
    const settings = useSettings(["useQuickCss", "plugins.*"]);

    return (
        <Section title="Style">
            <Rows>
                {STYLE_PLUGINS.map(name => {
                    const enabled = isPluginEnabled(name);
                    return (
                        <SwitchRow
                            key={name}
                            title={plugins[name].title}
                            description={plugins[name].description}
                            value={enabled}
                            onChange={value => setPluginEnabled(name, value)}
                            below={enabled && <PluginFields name={name} />}
                        />
                    );
                })}
                <SwitchRow
                    title="Feuille de style personnalisée"
                    description="Applique tes propres styles CSS"
                    value={settings.useQuickCss}
                    onChange={value => { settings.useQuickCss = value; }}
                    below={settings.useQuickCss && (
                        <Button size="small" variant="secondary" onClick={() => void VencordNative.quickCss.openEditor()}>Modifier le CSS</Button>
                    )}
                />
            </Rows>
        </Section>
    );
}

function ThemesSection() {
    const [view, setView] = useState<"local" | "online">("local");

    return (
        <Section
            title="Thèmes"
            description="Si Discord devient lent, désactive tes thèmes et ta feuille de style pour vérifier : ils en sont souvent la cause."
            actions={(
                <Segmented
                    label="Source des thèmes"
                    options={[{ id: "local", label: "Mes thèmes" }, { id: "online", label: "Par lien" }]}
                    value={view}
                    onChange={setView}
                />
            )}
        >
            <CspErrorCard />
            {view === "local" ? <LocalThemesTab /> : <OnlineThemesTab />}
        </Section>
    );
}

function AppearanceTab() {
    return (
        <SettingsTab>
            <div className="xc-page">
                <StyleSection />
                {IS_USERSCRIPT
                    ? (
                        <Section title="Thèmes">
                            <Rows>
                                <Row
                                    title="Indisponibles dans le userscript"
                                    description={<>Installe tes thèmes avec <Link href={getStylusWebStoreUrl()}>l'extension Stylus</Link>.</>}
                                />
                            </Rows>
                        </Section>
                    )
                    : <ThemesSection />}
            </div>
        </SettingsTab>
    );
}

export default wrapTab(AppearanceTab, "Apparence");
