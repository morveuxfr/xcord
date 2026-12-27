/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { clearSeenAnnouncements } from "@api/Announcements";
import { formatLastConnection, getConnectionTimes } from "@api/LastConnection";
import { openNotificationLogModal } from "@api/Notifications/notificationLog";
import { askPhoenix, usePhoenixState } from "@api/Phoenix";
import { useReminders } from "@api/Reminders";
import { useSettings } from "@api/Settings";
import { getXcordRpcStatus, XCORD_RPC_EVENT } from "@api/XcordRpc";
import { installXcordUpdate } from "@api/XcordUpdater";
import { Button } from "@components/Button";
import { CheckedTextInput } from "@components/CheckedTextInput";
import { ClockIcon, FolderIcon, LogIcon, NotesIcon, PaintbrushIcon, PluginsIcon, RestartIcon, SearchIcon } from "@components/Icons";
import { SettingsTab, wrapTab } from "@components/settings/tabs/BaseTab";
import { RestartNotice } from "@components/settings/tabs/plugins";
import { openInbox } from "@components/xcord/Screen";
import { openXcordPage, Row, Rows, Section, SwitchRow, Tile } from "@components/xcord/ui";
import { XCordMark } from "@components/XCordLogo";
import { openPalette } from "@plugins/commandPalette";
import { isPluginEnabled, plugins } from "@plugins/index";
import { loggedErrors } from "@utils/Logger";
import { isPhoenix, relaunch } from "@utils/native";
import { promptToRestart } from "@utils/promptToRestart";
import { React, useEffect, useState } from "@webpack/common";

import { XCORD_PATCH_NOTES } from "./changelog";
import { shortVersion, statusLabel, updateLabel, useXcordUpdateState } from "./UpdatePanel";

const canUpdateHere = !IS_WEB || isPhoenix;

function validateMessagesUrl(value: string): true | string {
    try {
        return new URL(value).protocol === "https:" ? true : "HTTPS uniquement";
    } catch {
        return "URL invalide";
    }
}

function validateRpcText(value: string): true | string {
    if (!value.trim()) return "Texte requis";
    return value.length <= 128 ? true : "128 caractères maximum";
}

function useLastConnection() {
    const [label, setLabel] = useState("");

    useEffect(() => {
        let active = true;

        const refresh = async () => {
            const times = await getConnectionTimes();
            const timestamp = times.lastConnection ?? times.currentConnection;
            if (active && timestamp) setLabel(formatLastConnection(timestamp));
        };

        void refresh();
        const interval = setInterval(() => void refresh(), 60_000);
        return () => {
            active = false;
            clearInterval(interval);
        };
    }, []);

    return label;
}

function Overview() {
    const update = useXcordUpdateState();
    const lastConnection = useLastConnection();
    const pending = useReminders().filter(reminder => !reminder.fired).length;
    useSettings(["plugins.*"]);

    const names = Object.keys(plugins);
    const errors = loggedErrors.filter(entry => entry.level === "error").length;
    const updatable = Boolean(update.status?.available) || update.restartPending || update.installing;

    return (
        <>
            <header className="xc-hero">
                <XCordMark width={56} height={56} />
                <div>
                    <h2>xCord</h2>
                    <p>
                        {[
                            `Version ${shortVersion(XCORD_PATCH_NOTES.version)}`,
                            statusLabel(update),
                            lastConnection && `Dernière connexion ${lastConnection}`
                        ].filter(Boolean).join(" · ")}
                    </p>
                </div>
                {updatable && (
                    <div className="xc-actions">
                        <Button disabled={update.installing} onClick={() => void installXcordUpdate()}>{updateLabel(update)}</Button>
                    </div>
                )}
            </header>

            <RestartNotice />

            <div className="xc-tiles">
                <Tile
                    Icon={PluginsIcon}
                    value={`${names.filter(isPluginEnabled).length} sur ${names.length}`}
                    label="Plugins activés"
                    onClick={() => openXcordPage("plugins")}
                />
                <Tile Icon={ClockIcon} value={pending} label="Rappels à venir" onClick={() => openXcordPage("tools")} />
                <Tile
                    Icon={LogIcon}
                    value={errors}
                    tone={errors ? "critical" : undefined}
                    label="Erreurs depuis l'ouverture"
                    onClick={() => openXcordPage("update")}
                />
            </div>
        </>
    );
}

function Shortcuts() {
    return (
        <Section title="Raccourcis">
            <div className="xc-tiles">
                <Tile Icon={NotesIcon} label="Ouvrir l'Inbox" onClick={openInbox} />
                {isPluginEnabled("CommandPalette") && <Tile Icon={SearchIcon} label="Toutes les commandes" onClick={openPalette} />}
                <Tile Icon={LogIcon} label="Journal des notifications" onClick={openNotificationLogModal} />
                <Tile Icon={PaintbrushIcon} label="Modifier le CSS" onClick={() => void VencordNative.quickCss.openEditor()} />
                {!IS_WEB && <Tile Icon={FolderIcon} label="Dossier de données" onClick={() => void VencordNative.settings.openFolder()} />}
                <Tile Icon={RestartIcon} label="Relancer xCord" onClick={relaunch} />
            </div>
        </Section>
    );
}

function ApplicationSection() {
    const settings = useSettings(["disableBackgroundOptimization", "xcordUpdateCheck", "xcordAutoUpdate"]);
    if (!canUpdateHere && !IS_DISCORD_DESKTOP) return null;

    return (
        <Section title="Application">
            <Rows>
                {IS_DISCORD_DESKTOP && (
                    <SwitchRow
                        title="Garder la fenêtre active"
                        description="Empêche le client de se mettre en veille quand il perd le focus"
                        value={settings.disableBackgroundOptimization}
                        onChange={value => {
                            settings.disableBackgroundOptimization = value;
                            promptToRestart("relaunch");
                        }}
                    />
                )}
                {canUpdateHere && (
                    <SwitchRow
                        title="Chercher les mises à jour"
                        description="Prévient quand une nouvelle version est publiée, installable depuis le client"
                        value={settings.xcordUpdateCheck}
                        onChange={value => { settings.xcordUpdateCheck = value; }}
                    />
                )}
                {canUpdateHere && (
                    <SwitchRow
                        title="Installer automatiquement"
                        description="Applique la mise à jour sans demander, puis propose le redémarrage"
                        value={settings.xcordAutoUpdate}
                        onChange={value => { settings.xcordAutoUpdate = value; }}
                    />
                )}
            </Rows>
        </Section>
    );
}

function WindowSection() {
    const state = usePhoenixState();
    if (!state) return null;

    return (
        <Section title="Fenêtre">
            <Rows>
                <SwitchRow
                    title="Lancer avec Windows"
                    description="xCord démarre en arrière-plan, à côté de l'horloge"
                    value={state.autostart}
                    onChange={() => askPhoenix("autostart")}
                />
                <SwitchRow
                    title="Toujours au premier plan"
                    description="La fenêtre reste au-dessus des autres"
                    value={state.onTop}
                    onChange={() => askPhoenix("top")}
                />
                <SwitchRow
                    title="Mini-fenêtre"
                    description="Une petite fenêtre au premier plan. Pour revenir : ici, ou clic droit sur l'icône à côté de l'horloge"
                    value={state.mini}
                    onChange={() => askPhoenix("mini")}
                />
            </Rows>
        </Section>
    );
}

function IdentitySection() {
    const settings = useSettings(["xcordStatusBadge", "xcordRpcEnabled", "xcordRpcText"]);
    const [status, setStatus] = useState(getXcordRpcStatus);

    useEffect(() => {
        const update = () => setStatus(getXcordRpcStatus());
        window.addEventListener(XCORD_RPC_EVENT, update);
        return () => window.removeEventListener(XCORD_RPC_EVENT, update);
    }, []);

    return (
        <Section
            title="Identité"
            description={`Ce que les autres voient de xCord sur ton profil. Badge ${status.marked ? "visible" : "masqué"}, statut ${status.active ? "affiché" : "non affiché"}.`}
        >
            <Rows>
                <SwitchRow
                    title="Badge xCord"
                    description="Les autres utilisateurs de xCord voient un badge sur ton profil. Ajoute une marque invisible à ton statut Discord"
                    value={settings.xcordStatusBadge}
                    onChange={value => { settings.xcordStatusBadge = value; }}
                />
                <SwitchRow
                    title="Statut xCord"
                    description="Affiche un texte de ton choix dans ton statut. Ton statut d'avant revient si tu désactives"
                    value={settings.xcordRpcEnabled}
                    onChange={value => { settings.xcordRpcEnabled = value; }}
                    below={settings.xcordRpcEnabled && (
                        <CheckedTextInput
                            initialValue={settings.xcordRpcText}
                            onChange={value => { settings.xcordRpcText = value; }}
                            validate={validateRpcText}
                        />
                    )}
                />
            </Rows>
        </Section>
    );
}

function AnnouncementsSection() {
    const settings = useSettings(["announcementsEnabled", "announcementsUrl"]);

    return (
        <Section title="Annonces">
            <Rows>
                <SwitchRow
                    title="Annonces xCord"
                    description="Affiche les messages envoyés à tous les utilisateurs de xCord"
                    value={settings.announcementsEnabled}
                    onChange={value => { settings.announcementsEnabled = value; }}
                />
                <Row
                    title="Adresse des annonces"
                    description="Le lien https:// où xCord lit les annonces"
                    below={(
                        <CheckedTextInput
                            initialValue={settings.announcementsUrl}
                            onChange={value => { settings.announcementsUrl = value; }}
                            validate={validateMessagesUrl}
                        />
                    )}
                />
                <Row title="Revoir les annonces" description="Recharge xCord et affiche de nouveau celles que tu as déjà lues">
                    <Button size="small" variant="secondary" onClick={() => void clearSeenAnnouncements().then(() => location.reload())}>Revoir</Button>
                </Row>
            </Rows>
        </Section>
    );
}

function HomeTab() {
    return (
        <SettingsTab>
            <div className="xc-page">
                <Overview />
                <Shortcuts />
                <ApplicationSection />
                <WindowSection />
                <IdentitySection />
                <AnnouncementsSection />
            </div>
        </SettingsTab>
    );
}

export default wrapTab(HomeTab, "Accueil");
