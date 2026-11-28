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
import { XCordLogo } from "@components/XCordLogo";
import { Margins } from "@utils/margins";
import { relaunch } from "@utils/native";
import { promptToRestart } from "@utils/promptToRestart";
import { React, useEffect, useState } from "@webpack/common";

const swatches = ["#000000", "#ffffff"];

function validateMessagesUrl(value: string): true | string {
    try {
        return new URL(value).protocol === "https:" ? true : "HTTPS uniquement";
    } catch {
        return "URL invalide";
    }
}

function MessagesUrl() {
    const settings = useSettings(["announcementsUrl"]);

    return (
        <CheckedTextInput
            key="announcementsUrl"
            initialValue={settings.announcementsUrl}
            onChange={v => { settings.announcementsUrl = v; }}
            validate={validateMessagesUrl}
        />
    );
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

function XcordRpc() {
    const settings = useSettings(["xcordRpcEnabled", "xcordRpcText"]);
    const [active, setActive] = useState(() => getXcordRpcStatus().active);

    useEffect(() => {
        const update = () => setActive(getXcordRpcStatus().active);
        window.addEventListener(XCORD_RPC_EVENT, update);
        return () => window.removeEventListener(XCORD_RPC_EVENT, update);
    }, []);

    return (
        <>
            <FormSwitch
                title="Rich Presence xCord"
                description="Affiche xCord dans ton statut personnalisé. Ton statut d'origine est restauré à la désactivation."
                value={settings.xcordRpcEnabled}
                hideBorder
                onChange={v => { settings.xcordRpcEnabled = v; }}
            />
            <Paragraph className={`xcord-last-connection${active ? " xcord-rpc-active" : ""}`}>
                RPC : {active ? "actif" : "inactif"}
            </Paragraph>
            <CheckedTextInput
                key="xcordRpcText"
                initialValue={settings.xcordRpcText}
                onChange={v => { settings.xcordRpcText = v; }}
                validate={validateRpcText}
            />
        </>
    );
}

function Switches() {
    const settings = useSettings(["useQuickCss", "disableBackgroundOptimization", "announcementsEnabled"]);

    const rows = [
        {
            key: "useQuickCss",
            title: "Custom CSS",
            description: "Apply your configured stylesheet",
            value: settings.useQuickCss,
            onChange: (v: boolean) => { settings.useQuickCss = v; }
        },
        IS_DISCORD_DESKTOP && {
            key: "background",
            title: "Keep window active",
            description: "Prevent the client from unloading when unfocused",
            value: settings.disableBackgroundOptimization,
            onChange: (v: boolean) => {
                settings.disableBackgroundOptimization = v;
                promptToRestart("relaunch");
            }
        },
        {
            key: "announcements",
            title: "Global messages",
            description: "Show messages published to every xCord install",
            value: settings.announcementsEnabled,
            onChange: (v: boolean) => { settings.announcementsEnabled = v; }
        }
    ].filter(Boolean) as Array<{ key: string; title: string; description?: string; value: boolean; onChange(v: boolean): void; }>;

    return <>{rows.map(row => (
        <FormSwitch
            key={row.key}
            title={row.title}
            description={row.description}
            value={row.value}
            hideBorder
            onChange={row.onChange}
        />
    ))}</>;
}

function XCordSettings() {
    return (
        <SettingsTab>
            <header className="xcord-tab-header">
                <XCordLogo width={40} height={40} />
                <div>
                    <Heading className={Margins.bottom8}>xCord</Heading>
                    <Paragraph>Minimal client. No noise.</Paragraph>
                    <LastConnection />
                </div>
            </header>

            <div className="xcord-swatches" aria-hidden="true">
                {swatches.map(color => <span key={color} style={{ backgroundColor: color }} />)}
            </div>

            <Divider className={Margins.top16} />

            <section>
                <Heading className={Margins.bottom8}>Preferences</Heading>
                <div className="xcord-settings-rows">
                    <Switches />
                </div>
            </section>

            <Divider className={Margins.top16} />

            <section>
                <Heading className={Margins.bottom8}>Rich Presence</Heading>
                <div className="xcord-settings-rows">
                    <XcordRpc />
                </div>
            </section>

            <Divider className={Margins.top16} />

            <section>
                <Heading className={Margins.bottom8}>Messages</Heading>
                <Paragraph className={Margins.bottom8}>
                    Public HTTPS URL of the messages feed shared by all installs.
                </Paragraph>
                <MessagesUrl />
            </section>

            <Divider className={Margins.top16} />

            <section>
                <Heading className={Margins.bottom8}>Actions</Heading>
                <QuickActionCard>
                    <QuickAction Icon={LogIcon} text="Notification log" action={openNotificationLogModal} />
                    <QuickAction Icon={LogIcon} text="Replay messages" action={() => void clearSeenAnnouncements().then(() => location.reload())} />
                    <QuickAction Icon={PaintbrushIcon} text="Edit stylesheet" action={() => VencordNative.quickCss.openEditor()} />
                    <QuickAction Icon={RestartIcon} text="Relaunch" action={relaunch} />
                    <QuickAction Icon={FolderIcon} text="Open data folder" action={() => VencordNative.settings.openFolder()} />
                </QuickActionCard>
            </section>
        </SettingsTab>
    );
}

export default wrapTab(XCordSettings, "xCord");
