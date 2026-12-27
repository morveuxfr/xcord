/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./commandPalette.css";

import { openNotificationLogModal } from "@api/Notifications/notificationLog";
import { askPhoenix } from "@api/Phoenix";
import { applyProfile } from "@api/PluginProfiles";
import { insertQuickReply } from "@api/QuickReplies";
import { Settings } from "@api/Settings";
import { openInbox } from "@components/xcord/Screen";
import { fold, openXcordPage, type XcordPage } from "@components/xcord/ui";
import { openModal } from "@utils/modal";
import { isPhoenix, relaunch } from "@utils/native";
import { findByPropsLazy } from "@webpack";
import { React, showToast, useEffect, useRef, useState } from "@webpack/common";

import { toggleFocusMode } from "./focusMode";
import { isPluginEnabled, plugins, setPluginEnabled } from "./index";
import { toggleSpotify } from "./spotifyPlayer";
import { definePlugin } from "./types";
import { Modal } from "./ui";

const VoiceActions = findByPropsLazy("toggleSelfMute", "toggleSelfDeaf");

interface Command {
    label: string;
    kind: string;
    run(): void;
}

const settingsPage = (label: string, page: XcordPage): Command => ({ label, kind: "Réglages", run: () => openXcordPage(page) });

function getCommands(): Command[] {
    return [
        { label: "Ouvrir l'Inbox", kind: "Ouvrir", run: () => openInbox() },
        { label: "Journal des notifications", kind: "Ouvrir", run: openNotificationLogModal },
        settingsPage("Accueil", "main"),
        settingsPage("Plugins", "plugins"),
        settingsPage("Apparence et thèmes", "themes"),
        settingsPage("Outils : profils, réponses et rappels", "tools"),
        settingsPage("Sauvegarde", "backup"),
        settingsPage("Maintenance : mises à jour et diagnostic", "update"),
        ...Settings.xcordProfiles.map(profile => ({ label: `Passer au profil ${profile.name}`, kind: "Profil", run: () => applyProfile(profile) })),
        ...Settings.xcordQuickReplies.map(reply => ({ label: `Insérer « ${reply.title} »`, kind: "Réponse", run: () => insertQuickReply(reply) })),
        { label: "Couper ou rétablir le micro", kind: "Action", run: () => VoiceActions.toggleSelfMute() },
        { label: "Couper ou rétablir le son", kind: "Action", run: () => VoiceActions.toggleSelfDeaf() },
        ...isPluginEnabled("SpotifyPlayer") ? [{ label: "Lecture ou pause Spotify", kind: "Action", run: toggleSpotify }] : [],
        ...isPluginEnabled("FocusMode") ? [{ label: "Mode concentration", kind: "Action", run: toggleFocusMode }] : [],
        ...isPhoenix ? [
            { label: "Mini-fenêtre", kind: "Fenêtre", run: () => askPhoenix("mini") },
            { label: "Toujours au premier plan", kind: "Fenêtre", run: () => askPhoenix("top") }
        ] : [],
        { label: "Modifier la feuille de style", kind: "Action", run: () => void VencordNative.quickCss.openEditor() },
        { label: "Relancer xCord", kind: "Action", run: relaunch },
        ...Object.values(plugins).map(plugin => {
            const enabled = isPluginEnabled(plugin.name);
            const label = plugin.title ?? plugin.name;
            return {
                label: `${enabled ? "Désactiver" : "Activer"} ${label}`,
                kind: "Plugin",
                run() {
                    setPluginEnabled(plugin.name, !enabled);
                    showToast({ text: `${label} ${enabled ? "désactivé" : "activé"}`, variant: "success" });
                }
            };
        })
    ];
}

function Palette({ onClose }: { onClose(): void; }) {
    const [commands] = useState(getCommands);
    const [query, setQuery] = useState("");
    const [selected, setSelected] = useState(0);
    const list = useRef<HTMLUListElement>(null);

    const words = fold(query).split(/\s+/).filter(Boolean);
    const shown = commands.filter(command => {
        const text = fold(`${command.label} ${command.kind}`);
        return words.every(word => text.includes(word));
    });

    useEffect(() => {
        list.current?.children[selected]?.scrollIntoView({ block: "nearest" });
    }, [selected]);

    const run = (command?: Command) => {
        if (!command) return;
        onClose();
        command.run();
    };

    return (
        <div className="xcord-cmd">
            <input
                autoFocus
                className="xcord-cmd-input"
                role="combobox"
                aria-expanded="true"
                aria-controls="xcord-cmd-list"
                aria-activedescendant={shown.length ? `xcord-cmd-${selected}` : undefined}
                aria-label="Chercher une commande"
                placeholder="Que veux-tu faire ?"
                value={query}
                onChange={event => { setQuery(event.currentTarget.value); setSelected(0); }}
                onKeyDown={event => {
                    if (event.key === "Enter") run(shown[selected]);
                    else if (event.key === "ArrowDown") setSelected((selected + 1) % (shown.length || 1));
                    else if (event.key === "ArrowUp") setSelected((selected + shown.length - 1) % (shown.length || 1));
                    else return;
                    event.preventDefault();
                }}
            />
            <ul className="xcord-cmd-list" id="xcord-cmd-list" role="listbox" ref={list}>
                {shown.map((command, i) => (
                    <li
                        key={`${command.kind}:${i}:${command.label}`}
                        id={`xcord-cmd-${i}`}
                        role="option"
                        aria-selected={i === selected}
                        onMouseMove={() => setSelected(i)}
                        onClick={() => run(command)}
                    >
                        {command.label}
                        <span>{command.kind}</span>
                    </li>
                ))}
            </ul>
            {!shown.length && <p className="xcord-cmd-empty">Aucune commande trouvée.</p>}
            <footer className="xcord-cmd-foot">
                <span><kbd>↑</kbd><kbd>↓</kbd> choisir</span>
                <span><kbd>Entrée</kbd> lancer</span>
                <span><kbd>Échap</kbd> fermer</span>
            </footer>
        </div>
    );
}

let isOpen = false;

export function openPalette() {
    if (isOpen) return;
    isOpen = true;
    openModal(props => (
        <Modal {...props} size="dynamic" className="xcord-cmd-modal" aria-label="Palette de commandes">
            <Palette onClose={props.onClose} />
        </Modal>
    ), { onCloseCallback: () => { isOpen = false; } });
}

function onKeyDown(event: KeyboardEvent) {
    if (!event.ctrlKey || !event.shiftKey || event.altKey || event.code !== "KeyP" && event.key.toLowerCase() !== "p") return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) openPalette();
}

export default definePlugin({
    name: "CommandPalette",
    title: "Palette de commandes",
    description: "Ctrl+Maj+P ouvre une barre de recherche pour lancer n'importe quelle action de xCord au clavier.",
    category: "interface",
    enabledByDefault: true,

    start() {
        document.addEventListener("keydown", onKeyDown, true);
    },

    stop() {
        document.removeEventListener("keydown", onKeyDown, true);
    }
});
