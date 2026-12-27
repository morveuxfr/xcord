/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addAccountCard, type CardState, removeAccountCard } from "@api/AccountPanel";
import { applyProfile, isProfileActive } from "@api/PluginProfiles";
import { useSettings } from "@api/Settings";
import { fold } from "@components/xcord/ui";
import type { Activity } from "@vencord/discord-types";
import { ApplicationStore, SelfPresenceStore, SessionsStore, useStateFromStores } from "@webpack/common";

import { definePlugin } from "../types";
import { formatClock, Icon, Icons, useNow, Widget } from "./shared";

const NAME = "GameCard";
const PLAYING = 0;

// Phoenix is a web page and cannot see running games: another open Discord tells it.
function currentGame(): Activity | null {
    const sessions = Object.values(SessionsStore.getSessions?.() ?? {}) as Array<{ activities?: Activity[]; }>;
    const all = [...SelfPresenceStore.getActivities(), ...sessions.flatMap(session => session.activities ?? [])];
    return all.find(activity => activity.type === PLAYING) ?? null;
}

export function gameImage(activity: Activity, icon?: string | null) {
    const id = activity.application_id;
    const image = activity.assets?.large_image;
    if (image?.startsWith("mp:")) return `https://media.discordapp.net/${image.slice(3)}`;
    if (id && image && /^\d+$/.test(image)) return `https://cdn.discordapp.com/app-assets/${id}/${image}.png?size=80`;
    return id && icon ? `https://cdn.discordapp.com/app-icons/${id}/${icon}.png?size=80` : null;
}

const useGame = () => useStateFromStores([SelfPresenceStore, SessionsStore], currentGame);

function useCardState(): CardState {
    return useGame() ? "show" : null;
}

function Card() {
    const game = useGame();
    const { xcordProfiles } = useSettings(["xcordProfiles", "plugins.*"]);
    const now = useNow(1000);
    if (!game) return null;

    const image = gameImage(game, game.application_id ? ApplicationStore.getApplication(game.application_id)?.icon : null);
    const start = Number(game.timestamps?.start) || 0;
    const profile = xcordProfiles.find(entry => /\bjeux?\b/.test(fold(entry.name)));

    return (
        <Widget
            label="Partie en cours"
            lead={image ? <img className="xcord-w-lead" src={image} alt="" /> : <span className="xcord-w-lead"><Icon d={Icons.game} size={20} /></span>}
            title={game.name}
            subtitle={start ? `Depuis ${formatClock(now - start)}` : game.details || "En jeu"}
            actions={profile && !isProfileActive(profile) && (
                <button type="button" className="xcord-w-btn" onClick={() => applyProfile(profile)}>Profil {profile.name}</button>
            )}
        />
    );
}

export default definePlugin({
    name: NAME,
    title: "Partie en cours",
    description: "Le jeu lancé et le temps de jeu, avec un bouton pour ton profil « Jeu » s'il existe. Dans Phoenix, il faut aussi que Discord soit ouvert à côté pour détecter le jeu.",
    category: "widgets",
    enabledByDefault: true,

    start: () => addAccountCard({ id: NAME, title: "Partie en cours", icon: Icons.game, order: 60, useCardState, Card }),
    stop: () => removeAccountCard(NAME)
});
