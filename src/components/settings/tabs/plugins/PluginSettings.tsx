/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Button } from "@components/Button";
import { Heading } from "@components/Heading";
import { Switch } from "@components/Switch";
import { plugins, type PluginSettingDef, pluginSettings } from "@plugins/index";
import { Modal, ModalBody, ModalTitle } from "@plugins/ui";
import { ModalSize, openModal } from "@utils/modal";
import { React, useState } from "@webpack/common";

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
            <span className="xc-row-text">
                <strong>{definition.label}</strong>
                {definition.description && <span>{definition.description}</span>}
            </span>

            {definition.type === "boolean" && (
                <Switch checked={Boolean(value)} onChange={commit} />
            )}

            {definition.type === "string" && (
                <input
                    type="text"
                    className="xc-input xcord-pl-input"
                    value={String(value ?? "")}
                    placeholder={definition.placeholder}
                    onChange={event => commit(event.target.value)}
                />
            )}

            {definition.type === "color" && (
                <input type="color" className="xcord-pl-color" value={String(value)} onChange={event => commit(event.target.value)} />
            )}

            {definition.type === "number" && (
                <input
                    type="number"
                    className="xc-input xcord-pl-input xcord-pl-input-number"
                    value={Number(value ?? 0)}
                    min={definition.min}
                    max={definition.max}
                    onChange={event => commit(Number(event.target.value))}
                />
            )}

            {definition.type === "action" && (
                <Button size="small" variant="secondary" onClick={definition.onClick}>{definition.button}</Button>
            )}

            {definition.type === "select" && (
                <select className="xc-input xcord-pl-input" value={String(value ?? "")} onChange={event => commit(event.target.value)}>
                    {definition.options.map(option => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                </select>
            )}
        </label>
    );
}

export function PluginFields({ name }: { name: string; }) {
    const definition = plugins[name];

    return (
        <div className="xcord-pl-settings">
            {Object.entries(definition.settings ?? {}).map(([key, setting]) => (
                <SettingField
                    key={key}
                    name={name}
                    settingKey={key}
                    definition={setting}
                    onChange={() => definition.onSettingChange?.(key)}
                />
            ))}
        </div>
    );
}

export function openPluginSettings(name: string) {
    const { title = name, description } = plugins[name];

    openModal(props => (
        <Modal {...props} size={ModalSize.MEDIUM} aria-label={`Réglages de ${title}`}>
            <ModalTitle><Heading>{title}</Heading></ModalTitle>
            <ModalBody>
                <div className="xcord-pl-panel">
                    <p className="xc-hint">{description}</p>
                    <PluginFields name={name} />
                    <div className="xc-actions"><Button size="small" onClick={props.onClose}>Terminé</Button></div>
                </div>
            </ModalBody>
        </Modal>
    ));
}
