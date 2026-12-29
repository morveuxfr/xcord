/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { CardToggles } from "@api/AccountPanel";
import { applyProfile, isProfileActive } from "@api/PluginProfiles";
import { insertQuickReply } from "@api/QuickReplies";
import { useSettings } from "@api/Settings";
import { openXcordPage, Segmented } from "@components/xcord/ui";
import { Logger } from "@utils/Logger";
import { findByCodeLazy } from "@webpack";
import { SelfPresenceStore, showToast, useRef, useState, useStateFromStores } from "@webpack/common";
import type { ComponentType } from "react";

import { toggleFocusMode } from "../focusMode";
import { isPluginEnabled } from "../index";
import { definePlugin } from "../types";
import { Icon, Icons, PopMenu } from "./shared";

const NAME = "QuickDock";
const MINUTE = 60_000;
const BACK = "M15.4 5.4 14 4l-8 8 8 8 1.4-1.4L8.8 12l6.6-6.6Z";

// Discord's own function, also behind its "for 1 hour" choices: it goes back to online by itself.
const setStatus = findByCodeLazy("nextStatus:", "statusExpiresAtMs") as (options: { nextStatus: string; durationMillis?: number; }) => Promise<void>;

const STATUSES = [
    { id: "online", label: "En ligne" },
    { id: "idle", label: "Absent" },
    { id: "dnd", label: "Ne pas déranger" },
    { id: "invisible", label: "Invisible" }
];

const DURATIONS = [
    { id: "0", label: "Toujours" },
    { id: "30", label: "30 min" },
    { id: "60", label: "1 h" },
    { id: "240", label: "4 h" }
];

function StatusMenu({ current, close }: { current: string; close(): void; }) {
    const [duration, setDuration] = useState("0");

    const choose = async ({ id, label }: typeof STATUSES[number]) => {
        close();
        const minutes = id === "online" ? 0 : Number(duration);
        try {
            await setStatus({ nextStatus: id, durationMillis: minutes ? minutes * MINUTE : undefined });
        } catch (error) {
            new Logger("Vyx:Dock").error("Impossible de changer le statut", error);
            showToast({ text: "Discord n'a pas changé ton statut", variant: "critical" });
            return;
        }
        if (minutes) showToast({ text: `${label} pendant ${DURATIONS.find(entry => entry.id === duration)!.label}` });
    };

    return (
        <>
            <div className="xcord-pop-title">Pendant</div>
            <Segmented label="Durée du statut" options={DURATIONS} value={duration} onChange={setDuration} />
            <div className="xcord-pop-title">Passer en</div>
            {STATUSES.map(status => (
                <button key={status.id} type="button" aria-pressed={current === status.id} onClick={() => void choose(status)}>
                    <i className="xcord-status" data-status={status.id} />{status.label}
                </button>
            ))}
        </>
    );
}

/** Two stacked sheets, the lower one lighter like in the logo. */
const DockIcon = () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
        <path d="M12 3.5 21 8.7 12 13.9 3 8.7 12 3.5Z" />
        <path d="m3.5 14.7 8.5 4.9 8.5-4.9" strokeOpacity=".5" />
    </svg>
);

const VIEWS = { profiles: "Profils", replies: "Réponses prêtes", status: "Statut" };

function Menu({ close }: { close(): void; }) {
    const [view, setView] = useState<keyof typeof VIEWS | null>(null);
    const { xcordProfiles, xcordQuickReplies } = useSettings(["xcordProfiles", "xcordQuickReplies"]);
    const status = useStateFromStores([SelfPresenceStore], () => SelfPresenceStore.getStatus());
    const manage = () => { close(); openXcordPage("tools"); };

    if (!view) return (
        <>
            <div className="xcord-pop-title">Au-dessus du profil</div>
            <CardToggles />
            <div className="xcord-pop-title">Raccourcis</div>
            <button type="button" onClick={() => setView("status")}><i className="xcord-status" data-status={status} />Statut</button>
            <button type="button" onClick={() => setView("profiles")}><Icon d={Icons.profile} />Profils</button>
            <button type="button" onClick={() => setView("replies")}><Icon d={Icons.reply} />Réponses prêtes</button>
            {isPluginEnabled("FocusMode") && <button type="button" onClick={() => { close(); toggleFocusMode(); }}><Icon d={Icons.focus} />Mode concentration</button>}
        </>
    );

    return (
        <>
            <button type="button" className="xcord-pop-back" aria-label="Retour" onClick={() => setView(null)}><Icon d={BACK} />{VIEWS[view]}</button>
            {view === "status" && <StatusMenu current={status} close={close} />}
            {view === "profiles" && <>
                {xcordProfiles.map(profile => (
                    <button key={profile.id} type="button" aria-pressed={isProfileActive(profile)} onClick={() => { close(); applyProfile(profile); }}>{profile.name}</button>
                ))}
                <button type="button" className="xcord-pop-muted" onClick={manage}>{xcordProfiles.length ? "Gérer les profils" : "Créer un profil"}</button>
            </>}
            {view === "replies" && <>
                {xcordQuickReplies.map(reply => (
                    <button key={reply.id} type="button" title={reply.text} onClick={() => { close(); insertQuickReply(reply); }}>{reply.title}</button>
                ))}
                <button type="button" className="xcord-pop-muted" onClick={manage}>{xcordQuickReplies.length ? "Gérer les réponses" : "Ajouter une réponse"}</button>
            </>}
        </>
    );
}

/** In Discord's top bar, next to the Inbox. */
export function WidgetsButton({ Button }: { Button: ComponentType<any>; }) {
    useSettings(["plugins.*"]);
    const ref = useRef<HTMLSpanElement>(null);
    const [open, setOpen] = useState(false);
    if (!isPluginEnabled(NAME)) return null;

    return (
        <span ref={ref} className="xcord-widgets-btn">
            <Button tooltip="Widgets Vyx" selected={open} onClick={() => setOpen(!open)} icon={DockIcon} />
            {open && ref.current && <PopMenu anchor={ref.current} onClose={() => setOpen(false)}><Menu close={() => setOpen(false)} /></PopMenu>}
        </span>
    );
}

export default definePlugin({
    name: NAME,
    title: "Menu des widgets",
    description: "Un seul bouton en haut à droite, à côté de l'Inbox : choisis ce qui s'affiche au-dessus de ton profil, change de statut avec une durée, de profil, ou insère une réponse prête.",
    category: "widgets",
    enabledByDefault: true
});
