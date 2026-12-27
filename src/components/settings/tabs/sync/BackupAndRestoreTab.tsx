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

import { createCopy, deleteCopy, getCopies, restoreCopy, type SettingsCopy } from "@api/AutoBackup";
import { useSettings } from "@api/Settings";
import { downloadSettingsBackup, uploadSettingsBackup } from "@api/SettingsSync/offline";
import { Button } from "@components/Button";
import { SettingsTab, wrapTab } from "@components/settings/tabs/BaseTab";
import { Row, Rows, Section, SwitchRow } from "@components/xcord/ui";
import { promptToRestart } from "@utils/promptToRestart";
import { React, showToast, useEffect, useState } from "@webpack/common";

const formatCopy = (at: number) => new Date(at).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" });

function CopiesSection() {
    const settings = useSettings(["xcordAutoBackup"]);
    const [copies, setCopies] = useState<SettingsCopy[]>([]);
    const refresh = () => getCopies().then(setCopies);

    const run = (action: () => Promise<unknown>) => void action()
        .then(refresh)
        .catch(error => showToast({ text: `Impossible : ${error instanceof Error ? error.message : String(error)}`, variant: "critical" }));

    useEffect(() => run(async () => undefined), []);

    const create = async () => {
        const created = await createCopy();
        showToast({ text: created ? "Copie créée" : "Rien n'a changé depuis la dernière copie", variant: created ? "success" : "default" });
    };

    const restore = async (copy: SettingsCopy) => {
        if (!confirm(`Revenir aux réglages du ${formatCopy(copy.at)} ? Tes réglages actuels seront copiés avant.`)) return;
        await restoreCopy(copy);
        promptToRestart(IS_WEB ? "reload" : "relaunch", {
            title: "Réglages restaurés",
            subtitle: "Redémarre xCord pour les appliquer.",
            confirmText: "Redémarrer",
            cancelText: "Plus tard"
        });
    };

    return (
        <Section
            title="Copies automatiques"
            description="Les 7 dernières copies restent dans xCord, sur ce PC. Pour changer de PC ou réinstaller, exporte un fichier."
            actions={<Button size="small" variant="secondary" onClick={() => run(create)}>Copier maintenant</Button>}
        >
            <Rows>
                <SwitchRow
                    title="Une copie par jour"
                    description="Seulement si tes réglages ont changé"
                    value={settings.xcordAutoBackup}
                    onChange={value => { settings.xcordAutoBackup = value; }}
                />
                {copies.map(copy => (
                    <Row key={copy.at} title={formatCopy(copy.at)}>
                        <Button size="small" variant="secondary" onClick={() => run(() => restore(copy))}>Restaurer</Button>
                        <Button size="small" variant="dangerSecondary" onClick={() => confirm("Supprimer cette copie ?") && run(() => deleteCopy(copy.at))}>Supprimer</Button>
                    </Row>
                ))}
            </Rows>
        </Section>
    );
}

function BackupAndRestoreTab() {
    return (
        <SettingsTab>
            <div className="xc-page">
                <Section
                    title="Fichier de sauvegarde"
                    description="Contient ta feuille de style, tes liens de thèmes, tes profils, tes réponses prêtes et les réglages des plugins, MP épinglés compris. Tes notes, tes rappels, ton fond d'écran et l'historique des messages n'y sont pas."
                >
                    <Rows>
                        <Row title="Exporter" description="Enregistre un fichier à garder ou à copier sur un autre PC">
                            <Button size="small" onClick={() => void downloadSettingsBackup()}>Exporter</Button>
                        </Row>
                        <Row title="Importer" description="Remplace tes réglages actuels par ceux du fichier">
                            <Button size="small" variant="secondary" onClick={() => void uploadSettingsBackup()}>Importer</Button>
                        </Row>
                    </Rows>
                </Section>
                <CopiesSection />
            </div>
        </SettingsTab>
    );
}

export default wrapTab(BackupAndRestoreTab, "Sauvegarde");
