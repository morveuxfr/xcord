/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { clearSeenAnnouncements } from "@api/Announcements";
import { formatLastConnection, getConnectionTimes } from "@api/LastConnection";
import { openNotificationLogModal } from "@api/Notifications/notificationLog";
import { useSettings } from "@api/Settings";
import { getXcordRpcStatus, XCORD_RPC_EVENT } from "@api/XcordRpc";
import { CheckedTextInput } from "@components/CheckedTextInput";
import { Divider } from "@components/Divider";
import { FormSwitch } from "@components/FormSwitch";
import { Heading } from "@components/Heading";
import { FolderIcon, LogIcon, PaintbrushIcon, RestartIcon } from "@components/Icons";
import { Paragraph } from "@components/Paragraph";
import { QuickAction, QuickActionCard } from "@components/settings/QuickAction";
import { SettingsTab, wrapTab } from "@components/settings/tabs/BaseTab";
import { XCordMark } from "@components/XCordLogo";
import { Margins } from "@utils/margins";
import { relaunch } from "@utils/native";
import { promptToRestart } from "@utils/promptToRestart";
import { React, useEffect, useState } from "@webpack/common";

const swatches = ["#000000", "#ffffff"];

interface SwitchRow {
    key: string;
    title: string;
    description?: string;
    value: boolean;
    onChange(value: boolean): void;
}

function SwitchList({ rows }: { rows: Array<SwitchRow | false>; }) {
    return (
        <div className="xcord-settings-rows">
            {(rows.filter(Boolean) as SwitchRow[]).map(row => (
                <FormSwitch
                    key={row.key}
                    title={row.title}
                    description={row.description}
                    value={row.value}
                    hideBorder
                    onChange={row.onChange}
                />
            ))}
        </div>
    );
}

function Section({ title, description, children }: React.PropsWithChildren<{ title: string; description?: string; }>) {
    return (
        <section className="xcord-settings-section">
            <Heading className={Margins.bottom8}>{title}</Heading>
            {description && <Paragraph className={Margins.bottom8}>{description}</Paragraph>}
            {children}
        </section>
    );
}

function validateMessagesUrl(value: string): true | string {
    try {
        return new URL(value).protocol === "https:" ? true : "HTTPS uniquement";
    } catch {
        return "URL invalide";
    }
}

function LastConnection() {
    const [label, setLabel] = useState("chargement...");

    useEffect(() => {
        let active = true;

        const refresh = async () => {
            const times = await getConnectionTimes();
            const timestamp = times.lastConnection ?? times.currentConnection;
            if (active) setLabel(timestamp ? formatLastConnection(timestamp) : "aucune donnée");
        };

        void refresh();
        const interval = setInterval(() => void refresh(), 60_000);
        return () => {
            active = false;
            clearInterval(interval);
        };
    }, []);

    return <Paragraph className="xcord-last-connection">Dernière connexion : {label}</Paragraph>;
}

function validateRpcText(value: string): true | string {
    if (!value.trim()) return "Texte requis";
    return value.length <= 128 ? true : "128 caractères maximum";
}

function IdentitySection() {
    const settings = useSettings(["xcordUserBadge", "xcordRpcEnabled", "xcordRpcText"]);
    const [status, setStatus] = useState(getXcordRpcStatus);

    useEffect(() => {
        const update = () => setStatus(getXcordRpcStatus());
        window.addEventListener(XCORD_RPC_EVENT, update);
        return () => window.removeEventListener(XCORD_RPC_EVENT, update);
    }, []);

    return (
        <Section
            title="Identité"
            description="Le badge et la Rich Presence partagent un seul statut personnalisé : activer l'un n'efface plus l'autre."
        >
            <SwitchList
                rows={[
                    {
                        key: "xcordUserBadge",
                        title: "Badge Utilisateur xCord",
                        description: "Ajoute une marque invisible à ton statut pour que les autres clients xCord affichent ton badge",
                        value: settings.xcordUserBadge,
                        onChange: v => { settings.xcordUserBadge = v; }
                    },
                    {
                        key: "xcordRpcEnabled",
                        title: "Rich Presence xCord",
                        description: "Affiche ton texte xCord dans ton statut personnalisé ; ton statut d'origine est restauré à la désactivation",
                        value: settings.xcordRpcEnabled,
                        onChange: v => { settings.xcordRpcEnabled = v; }
                    }
                ]}
            />
            <Paragraph className={`xcord-last-connection${status.marked ? " xcord-rpc-active" : ""}`}>
                Badge : {status.marked ? "visible par les autres" : "masqué"} · RPC : {status.active ? "actif" : "inactif"}
            </Paragraph>
            {settings.xcordRpcEnabled && (
                <CheckedTextInput
                    key="xcordRpcText"
                    initialValue={settings.xcordRpcText}
                    onChange={v => { settings.xcordRpcText = v; }}
                    validate={validateRpcText}
                />
            )}
        </Section>
    );
}

function MembersSection() {
    const settings = useSettings(["xcordPlatformIndicator", "xcordLastSeen", "xcordLastSeenMessages"]);

    return (
        <Section title="Membres">
            <SwitchList
                rows={[
                    {
                        key: "xcordPlatformIndicator",
                        title: "Indicateur de plateforme",
                        description: "Montre sur quel appareil un membre est connecté",
                        value: settings.xcordPlatformIndicator,
                        onChange: v => { settings.xcordPlatformIndicator = v; }
                    },
                    {
                        key: "xcordLastSeen",
                        title: "Durée d'inactivité",
                        description: "Affiche depuis combien de temps un membre est hors ligne, dans la liste des membres et sur son profil",
                        value: settings.xcordLastSeen,
                        onChange: v => { settings.xcordLastSeen = v; }
                    },
                    settings.xcordLastSeen && {
                        key: "xcordLastSeenMessages",
                        title: "Inactivité sur les messages",
                        description: "Répète la durée à côté de chaque message : utile, mais chargé",
                        value: settings.xcordLastSeenMessages,
                        onChange: v => { settings.xcordLastSeenMessages = v; }
                    }
                ]}
            />
        </Section>
    );
}

function ClientSection() {
    const settings = useSettings([
        "useQuickCss",
        "disableBackgroundOptimization",
        "announcementsEnabled",
        "xcordUpdateCheck",
        "xcordAutoUpdate"
    ]);

    return (
        <Section title="Client">
            <SwitchList
                rows={[
                    {
                        key: "useQuickCss",
                        title: "Feuille de style personnalisée",
                        description: "Applique ton CSS xCord",
                        value: settings.useQuickCss,
                        onChange: v => { settings.useQuickCss = v; }
                    },
                    IS_DISCORD_DESKTOP && {
                        key: "background",
                        title: "Garder la fenêtre active",
                        description: "Empêche le client de se mettre en veille quand il perd le focus",
                        value: settings.disableBackgroundOptimization,
                        onChange: v => {
                            settings.disableBackgroundOptimization = v;
                            promptToRestart("relaunch");
                        }
                    },
                    {
                        key: "announcements",
                        title: "Messages globaux",
                        description: "Affiche les messages publiés à toutes les installations xCord",
                        value: settings.announcementsEnabled,
                        onChange: v => { settings.announcementsEnabled = v; }
                    },
                    !IS_WEB && {
                        key: "xcordUpdateCheck",
                        title: "Mises à jour xCord",
                        description: "Prévient quand une nouvelle version est publiée, installable depuis le client",
                        value: settings.xcordUpdateCheck,
                        onChange: v => { settings.xcordUpdateCheck = v; }
                    },
                    !IS_WEB && {
                        key: "xcordAutoUpdate",
                        title: "Installer automatiquement",
                        description: "Applique la mise à jour sans demander, puis propose le redémarrage",
                        value: settings.xcordAutoUpdate,
                        onChange: v => { settings.xcordAutoUpdate = v; }
                    }
                ]}
            />
        </Section>
    );
}

function MessagesSection() {
    const settings = useSettings(["announcementsUrl"]);

    return (
        <Section title="Flux de messages" description="URL HTTPS publique du flux partagé par toutes les installations.">
            <CheckedTextInput
                key="announcementsUrl"
                initialValue={settings.announcementsUrl}
                onChange={v => { settings.announcementsUrl = v; }}
                validate={validateMessagesUrl}
            />
        </Section>
    );
}

function XCordSettings() {
    return (
        <SettingsTab>
            <header className="xcord-tab-header">
                <XCordMark width={40} height={40} />
                <div>
                    <Heading className={Margins.bottom8}>xCord</Heading>
                    <Paragraph>Client minimal. Sans bruit.</Paragraph>
                    <LastConnection />
                </div>
            </header>

            <div className="xcord-swatches" aria-hidden="true">
                {swatches.map(color => <span key={color} style={{ backgroundColor: color }} />)}
            </div>

            <Divider className={Margins.top16} />
            <ClientSection />

            <Divider className={Margins.top16} />
            <IdentitySection />

            <Divider className={Margins.top16} />
            <MembersSection />

            <Divider className={Margins.top16} />
            <MessagesSection />

            <Divider className={Margins.top16} />
            <Section title="Actions">
                <QuickActionCard>
                    <QuickAction Icon={LogIcon} text="Journal des notifications" action={openNotificationLogModal} />
                    <QuickAction Icon={LogIcon} text="Rejouer les messages" action={() => void clearSeenAnnouncements().then(() => location.reload())} />
                    <QuickAction Icon={PaintbrushIcon} text="Éditer la feuille de style" action={() => VencordNative.quickCss.openEditor()} />
                    <QuickAction Icon={RestartIcon} text="Relancer" action={relaunch} />
                    {!IS_WEB && <QuickAction Icon={FolderIcon} text="Ouvrir le dossier de données" action={() => VencordNative.settings.openFolder()} />}
                </QuickActionCard>
            </Section>
        </SettingsTab>
    );
}

export default wrapTab(XCordSettings, "xCord");
