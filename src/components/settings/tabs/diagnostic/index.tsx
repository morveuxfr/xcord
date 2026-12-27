/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { isSafeMode, setSafeMode } from "@api/SafeMode";
import { Button } from "@components/Button";
import { XCORD_PATCH_NOTES } from "@components/settings/tabs/xcord/changelog";
import { Empty } from "@components/xcord/Screen";
import { Row, Rows, Section } from "@components/xcord/ui";
import { failedPlugins, isPluginEnabled, plugins } from "@plugins/index";
import { copyWithToast } from "@utils/discord";
import { loggedErrors } from "@utils/Logger";
import { isPhoenix } from "@utils/native";
import { React, useState } from "@webpack/common";

const title = (name: string) => plugins[name].title ?? name;

function getFacts(): Array<[string, string]> {
    const names = Object.keys(plugins);
    const heap = (performance as any).memory?.usedJSHeapSize;
    const engine = /(?:Edg|Chrome)\/([\d.]+)/.exec(navigator.userAgent)?.[1];

    return [
        ["Version", `${XCORD_PATCH_NOTES.version} (${isPhoenix ? "Phoenix" : IS_WEB ? "Web" : "Discord"})`],
        ["Moteur", engine ? `Chromium ${engine}` : "inconnu"],
        ["Plugins activés", `${names.filter(isPluginEnabled).length} sur ${names.length}`],
        ["Plugins en échec", failedPlugins.size ? [...failedPlugins].map(title).join(", ") : "aucun"],
        ...heap ? [["Mémoire JavaScript", `${Math.round(heap / 1024 / 1024)} Mo (la page seule, pas toute l'application)`] as [string, string]] : [],
        ["Ouvert depuis", `${Math.round(performance.now() / 60_000)} min`]
    ];
}

const time = (at: number) => new Date(at).toLocaleTimeString("fr-FR");

export function DiagnosticPanel() {
    const [, refresh] = useState(0);
    const facts = getFacts();
    const errors = [...loggedErrors].reverse();

    const copy = () => copyWithToast([
        ...facts.map(([label, value]) => `${label} : ${value}`),
        "",
        ...errors.map(e => `${time(e.at)} [${e.level}] ${e.source} : ${e.message}`)
    ].join("\n"), "Rapport copié");

    return (
        <>
            <Section
                title="État"
                actions={<>
                    <Button size="small" variant="secondary" onClick={copy}>Copier le rapport</Button>
                    <Button size="small" variant="secondary" onClick={() => refresh(n => n + 1)}>Actualiser</Button>
                </>}
            >
                <dl className="xc-rows xcord-diag-facts">
                    {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
                </dl>
            </Section>

            <Section title="Dépannage">
                <Rows>
                    <Row
                        title="Mode dépannage"
                        description="Recharge xCord sans plugins, sans thèmes et sans CSS. Si le problème disparaît, l'un d'eux en est la cause. Tes réglages ne changent pas."
                    >
                        <Button size="small" variant={isSafeMode ? "primary" : "secondary"} onClick={() => setSafeMode(!isSafeMode)}>
                            {isSafeMode ? "Quitter le mode dépannage" : "Relancer sans plugins"}
                        </Button>
                    </Row>
                </Rows>
            </Section>

            <Section title="Journal des erreurs" description="Les 50 dernières erreurs de xCord depuis son ouverture. Rien n'est envoyé.">
                {errors.length
                    ? <ul className="xc-card xcord-diag-log">
                        {errors.map((e, i) => (
                            <li key={i} data-level={e.level}>
                                <span>{time(e.at)} · {e.level === "error" ? "Erreur" : "Avertissement"} · {e.source}</span>
                                {e.message}
                            </li>
                        ))}
                    </ul>
                    : <Empty title="Aucune erreur" />}
            </Section>
        </>
    );
}
