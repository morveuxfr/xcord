/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { needsRestart } from "@api/PluginProfiles";
import { useSettings } from "@api/Settings";
import { Button } from "@components/Button";
import { CogWheel } from "@components/Icons";
import { SettingsTab, wrapTab } from "@components/settings/tabs/BaseTab";
import { Switch } from "@components/Switch";
import { Empty } from "@components/xcord/Screen";
import { fold, openXcordPage, Segmented } from "@components/xcord/ui";
import { isPluginEnabled, type PluginCategory, type PluginDefinition, plugins, setPluginEnabled } from "@plugins/index";
import { relaunch } from "@utils/native";
import { React, useMemo, useState } from "@webpack/common";

import { openPluginSettings } from "./PluginSettings";

const CATEGORIES: Array<{ id: PluginCategory | "all"; label: string; }> = [
    { id: "all", label: "Tout" },
    { id: "messages", label: "Messages" },
    { id: "members", label: "Membres" },
    { id: "privacy", label: "Confidentialité" },
    { id: "interface", label: "Interface" },
    { id: "widgets", label: "Widgets" },
    { id: "xcord", label: "xCord" }
];

type Filter = "all" | "on" | "off";

const titleOf = (definition: PluginDefinition) => definition.title ?? definition.name;

export function RestartNotice() {
    useSettings(["plugins.*"]);
    if (!Object.keys(plugins).some(needsRestart)) return null;

    return (
        <div className="xc-notice" role="status">
            Certains changements attendent un redémarrage.
            <Button size="small" onClick={relaunch}>Redémarrer</Button>
        </div>
    );
}

function PluginRow({ definition }: { definition: PluginDefinition; }) {
    const { name, description, settings } = definition;
    const title = titleOf(definition);

    return (
        <div className="xc-row xcord-pl-row">
            <span className="xc-row-text">
                <strong>
                    {title}
                    {needsRestart(name) && <span className="xc-badge">Redémarrage requis</span>}
                </strong>
                <span>{description}</span>
            </span>

            {settings && (
                <Button size="iconOnly" variant="none" aria-label={`Réglages de ${title}`} title="Réglages" onClick={() => openPluginSettings(name)}>
                    <CogWheel width={20} height={20} />
                </Button>
            )}

            <label className="xcord-pl-switch" aria-label={title}>
                <Switch checked={isPluginEnabled(name)} onChange={value => setPluginEnabled(name, value)} />
            </label>
        </div>
    );
}

function PluginsTab() {
    useSettings(["plugins.*"]);

    const [query, setQuery] = useState("");
    const [category, setCategory] = useState<PluginCategory | "all">("all");
    const [filter, setFilter] = useState<Filter>("all");

    const all = useMemo(() => Object.values(plugins).sort((a, b) => titleOf(a).localeCompare(titleOf(b))), []);
    const activeCount = all.filter(definition => isPluginEnabled(definition.name)).length;
    const words = fold(query).split(/\s+/).filter(Boolean);

    const shown = all.filter(definition => {
        if (category !== "all" && definition.category !== category) return false;
        if (filter !== "all" && isPluginEnabled(definition.name) !== (filter === "on")) return false;

        const text = fold(`${titleOf(definition)} ${definition.name} ${definition.description}`);
        return words.every(word => text.includes(word));
    });

    return (
        <SettingsTab>
            <div className="xc-page xcord-pl-page">
                <RestartNotice />

                <div className="xcord-pl-find">
                    <input
                        type="search"
                        className="xc-input"
                        value={query}
                        placeholder="Chercher un plugin"
                        aria-label="Chercher un plugin"
                        onChange={event => setQuery(event.target.value)}
                    />
                    <Button variant="secondary" onClick={() => openXcordPage("tools")}>Profils</Button>
                </div>

                <div className="xcord-pl-filters">
                    <Segmented label="Catégorie" options={CATEGORIES} value={category} onChange={setCategory} />
                    <Segmented
                        label="État"
                        options={[
                            { id: "all", label: "Tous", count: all.length },
                            { id: "on", label: "Activés", count: activeCount },
                            { id: "off", label: "Désactivés", count: all.length - activeCount }
                        ]}
                        value={filter}
                        onChange={setFilter}
                    />
                </div>

                {shown.length
                    ? <div className="xc-rows">{shown.map(definition => <PluginRow key={definition.name} definition={definition} />)}</div>
                    : <Empty title="Aucun plugin ne correspond">Essaie un autre mot ou un autre filtre.</Empty>}
            </div>
        </SettingsTab>
    );
}

export default wrapTab(PluginsTab, "Plugins");
