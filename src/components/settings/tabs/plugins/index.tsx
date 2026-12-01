/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useSettings } from "@api/Settings";
import { Heading } from "@components/Heading";
import { Paragraph } from "@components/Paragraph";
import { SettingsTab, wrapTab } from "@components/settings/tabs/BaseTab";
import { XCordMark } from "@components/XCordLogo";
import {
    isPluginEnabled,
    isPluginRunning,
    type PluginCategory,
    type PluginDefinition,
    plugins,
    type PluginSettingDef,
    pluginSettings,
    setPluginEnabled
} from "@plugins/index";
import { Margins } from "@utils/margins";
import { React, useMemo, useState } from "@webpack/common";

const CATEGORIES: Array<{ id: PluginCategory | "all"; label: string; }> = [
    { id: "all", label: "Tout" },
    { id: "messages", label: "Messages" },
    { id: "members", label: "Membres" },
    { id: "privacy", label: "Confidentialité" },
    { id: "interface", label: "Interface" },
    { id: "xcord", label: "xCord" }
];

type Filter = "all" | "on" | "off";

function SettingField({ name, settingKey, definition, onChange }: {
    name: string;
    settingKey: string;
    definition: PluginSettingDef;
    onChange(): void;
}) {
    const store = pluginSettings(name);
    const [value, setValue] = useState(() => store[settingKey]);

    const commit = (next: any) => {
        store[settingKey] = next;
        setValue(next);
        onChange();
    };

    return (
        <label className="xcord-pl-field">
            <span className="xcord-pl-field-text">
                <strong>{definition.label}</strong>
                {definition.description && <span>{definition.description}</span>}
            </span>

            {definition.type === "boolean" && (
                <input
                    type="checkbox"
                    className="xcord-pl-check"
                    checked={Boolean(value)}
                    onChange={event => commit(event.target.checked)}
                />
            )}

            {definition.type === "string" && (
                <input
                    type="text"
                    className="xcord-pl-input"
                    value={String(value ?? "")}
                    placeholder={definition.placeholder}
                    onChange={event => commit(event.target.value)}
                />
            )}

            {definition.type === "number" && (
                <input
                    type="number"
                    className="xcord-pl-input xcord-pl-input-number"
                    value={Number(value ?? 0)}
                    min={definition.min}
                    max={definition.max}
                    onChange={event => commit(Number(event.target.value))}
                />
            )}

            {definition.type === "select" && (
                <select className="xcord-pl-input" value={String(value ?? "")} onChange={event => commit(event.target.value)}>
                    {definition.options.map(option => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                </select>
            )}
        </label>
    );
}

function PluginRow({ definition, expanded, onToggleExpand }: {
    definition: PluginDefinition;
    expanded: boolean;
    onToggleExpand(): void;
}) {
    const [, force] = useState(0);
    const rerender = () => force(tick => tick + 1);

    const enabled = isPluginEnabled(definition.name);
    const settingKeys = Object.keys(definition.settings ?? {});
    const pendingRestart = enabled !== isPluginRunning(definition.name);

    return (
        <div className={`xcord-pl-row${enabled ? " xcord-pl-row-on" : ""}${expanded ? " xcord-pl-row-open" : ""}`}>
            <div className="xcord-pl-rail" aria-hidden="true" />

            <button
                type="button"
                className="xcord-pl-main"
                onClick={settingKeys.length ? onToggleExpand : undefined}
                aria-expanded={settingKeys.length ? expanded : undefined}
                disabled={!settingKeys.length}
            >
                <span className="xcord-pl-name">
                    {definition.name}
                    {settingKeys.length > 0 && <span className="xcord-pl-count">{settingKeys.length}</span>}
                    {pendingRestart && <span className="xcord-pl-restart">redémarrage requis</span>}
                </span>
                <span className="xcord-pl-desc">{definition.description}</span>
            </button>

            <button
                type="button"
                role="switch"
                aria-checked={enabled}
                aria-label={`${enabled ? "Désactiver" : "Activer"} ${definition.name}`}
                className="xcord-pl-switch"
                onClick={() => {
                    setPluginEnabled(definition.name, !enabled);
                    rerender();
                }}
            >
                <span className="xcord-pl-knob" />
            </button>

            {expanded && settingKeys.length > 0 && (
                <div className="xcord-pl-settings">
                    {settingKeys.map(key => (
                        <SettingField
                            key={key}
                            name={definition.name}
                            settingKey={key}
                            definition={definition.settings![key]}
                            onChange={() => definition.onSettingChange?.(key)}
                        />
                    ))}
                </div>
            )}
        </div>
    );
}

function PluginsTab() {
    useSettings(["plugins.*"]);

    const [query, setQuery] = useState("");
    const [category, setCategory] = useState<PluginCategory | "all">("all");
    const [filter, setFilter] = useState<Filter>("all");
    const [open, setOpen] = useState<string | null>(null);

    const all = useMemo(() => Object.values(plugins).sort((a, b) => a.name.localeCompare(b.name)), []);
    const activeCount = all.filter(definition => isPluginEnabled(definition.name)).length;

    const shown = all.filter(definition => {
        if (category !== "all" && definition.category !== category) return false;

        const enabled = isPluginEnabled(definition.name);
        if (filter === "on" && !enabled) return false;
        if (filter === "off" && enabled) return false;

        const needle = query.trim().toLowerCase();
        if (!needle) return true;
        return definition.name.toLowerCase().includes(needle) || definition.description.toLowerCase().includes(needle);
    });

    const countFor = (id: PluginCategory | "all") =>
        id === "all" ? all.length : all.filter(definition => definition.category === id).length;

    return (
        <SettingsTab>
            <header className="xcord-pl-header">
                <XCordMark width={34} height={34} />
                <div>
                    <Heading>Plugins</Heading>
                    <Paragraph>Chaque fonction de xCord est un plugin. Active, désactive, règle.</Paragraph>
                </div>
                <div className="xcord-pl-gauge" aria-label={`${activeCount} plugins actifs sur ${all.length}`}>
                    <strong>{activeCount}</strong>
                    <span>/ {all.length}</span>
                </div>
            </header>

            <div className={Margins.top16}>
                <input
                    type="search"
                    className="xcord-pl-search"
                    value={query}
                    placeholder="Chercher un plugin"
                    onChange={event => setQuery(event.target.value)}
                />
            </div>

            <div className="xcord-pl-bar">
                <div className="xcord-pl-cats">
                    {CATEGORIES.map(entry => (
                        <button
                            key={entry.id}
                            type="button"
                            className={`xcord-pl-cat${category === entry.id ? " xcord-pl-cat-on" : ""}`}
                            onClick={() => setCategory(entry.id)}
                        >
                            {entry.label}
                            <span>{countFor(entry.id)}</span>
                        </button>
                    ))}
                </div>

                <div className="xcord-pl-filters">
                    {([["all", "Tous"], ["on", "Actifs"], ["off", "Inactifs"]] as const).map(([id, label]) => (
                        <button
                            key={id}
                            type="button"
                            className={`xcord-pl-filter${filter === id ? " xcord-pl-filter-on" : ""}`}
                            onClick={() => setFilter(id)}
                        >
                            {label}
                        </button>
                    ))}
                </div>
            </div>

            <div className="xcord-pl-list">
                {shown.map(definition => (
                    <PluginRow
                        key={definition.name}
                        definition={definition}
                        expanded={open === definition.name}
                        onToggleExpand={() => setOpen(open === definition.name ? null : definition.name)}
                    />
                ))}

                {!shown.length && <Paragraph className="xcord-pl-empty">Aucun plugin ne correspond.</Paragraph>}
            </div>
        </SettingsTab>
    );
}

export default wrapTab(PluginsTab, "Plugins");
