/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { applyProfile, deleteProfile, enabledPlugins, isProfileActive, type PluginProfile, saveProfile } from "@api/PluginProfiles";
import { useSettings } from "@api/Settings";
import { Button } from "@components/Button";
import { Row, Rows, Section } from "@components/xcord/ui";
import { plugins } from "@plugins/index";
import { React, useState } from "@webpack/common";

// Starting points: what each one adds to, or removes from, the plugins that are on.
const STARTERS: Array<{ name: string; description: string; add: string[]; remove: string[]; }> = [
    { name: "Jeu", description: "Tes plugins actuels, sans les effets visuels ni les alertes", add: [], remove: ["Glass", "Wallpaper", "AutoBlur", "KeywordRadar", "BackOnline"] },
    { name: "Discret", description: "Tes plugins actuels, avec le flou automatique et les liens propres", add: ["AutoBlur", "ClearURLs"], remove: [] }
];

const summary = (profile: PluginProfile) => {
    const titles = profile.plugins.filter(name => plugins[name]).map(name => plugins[name].title ?? name);
    return titles.length ? titles.join(", ") : "Aucun plugin";
};

export function ProfilesSection() {
    const { xcordProfiles: profiles } = useSettings(["xcordProfiles", "plugins.*"]);
    const [name, setName] = useState("");
    const starters = STARTERS.filter(starter => !profiles.some(profile => profile.name === starter.name));

    const create = (profileName: string, enabled: string[]) => saveProfile({ id: crypto.randomUUID(), name: profileName, plugins: enabled });

    return (
        <Section title="Profils" description="Un profil retient quels plugins sont activés. Passe de l'un à l'autre en un clic, ici ou depuis la palette de commandes.">
            <Rows>
                {profiles.map(profile => {
                    const active = isProfileActive(profile);
                    return (
                        <Row
                            key={profile.id}
                            title={<>{profile.name}{active && <span className="xc-badge">Actif</span>}</>}
                            description={<span className="xc-clamp">{summary(profile)}</span>}
                        >
                            <Button size="small" disabled={active} onClick={() => applyProfile(profile)}>Activer</Button>
                            <Button
                                size="small"
                                variant="secondary"
                                disabled={active}
                                title="Remplace le contenu du profil par les plugins activés maintenant"
                                onClick={() => confirm(`Remplacer le contenu de « ${profile.name} » par les plugins activés maintenant ?`) && saveProfile({ ...profile, plugins: enabledPlugins() })}
                            >
                                Mettre à jour
                            </Button>
                            <Button size="small" variant="dangerSecondary" onClick={() => confirm(`Supprimer le profil « ${profile.name} » ?`) && deleteProfile(profile.id)}>Supprimer</Button>
                        </Row>
                    );
                })}
                {starters.map(starter => (
                    <Row key={starter.name} title={<>{starter.name}<span className="xc-badge">Modèle</span></>} description={starter.description}>
                        <Button
                            size="small"
                            variant="secondary"
                            onClick={() => create(starter.name, [...new Set([...enabledPlugins(), ...starter.add])].filter(plugin => !starter.remove.includes(plugin)))}
                        >
                            Créer
                        </Button>
                    </Row>
                ))}
                <form
                    className="xc-row xcord-profile-new"
                    onSubmit={event => {
                        event.preventDefault();
                        if (!name.trim()) return;
                        create(name.trim(), enabledPlugins());
                        setName("");
                    }}
                >
                    <input
                        className="xc-input"
                        aria-label="Nom du nouveau profil"
                        placeholder="Nouveau profil avec les plugins activés maintenant"
                        maxLength={40}
                        value={name}
                        onChange={event => setName(event.currentTarget.value)}
                    />
                    <Button type="submit" size="small" variant="secondary" disabled={!name.trim()}>Créer</Button>
                </form>
            </Rows>
        </Section>
    );
}
