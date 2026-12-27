/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addAccountCard, type CardState, removeAccountCard } from "@api/AccountPanel";
import { get, set } from "@api/DataStore";
import { showNotification } from "@api/Notifications";
import { applyProfile, enabledPlugins } from "@api/PluginProfiles";
import { Settings, useSettings } from "@api/Settings";
import { Logger } from "@utils/Logger";

import { pluginSettings } from "../index";
import { definePlugin } from "../types";
import { createSignal, formatClock, Icon, IconButton, Icons, useNow, Widget } from "./shared";

const NAME = "TimerCard";
const KEY = "xcord-timer";
const MINUTE = 60_000;
const logger = new Logger("xCord:Timer", "#5865f2");

type Phase = "work" | "break";

export interface TimerState {
    phase: Phase;
    endsAt: number;
    /** Time left when paused. */
    left?: number;
    /** What was on before the timer switched to a profile. */
    before?: string[];
}

const timer = createSignal<TimerState | null>(null);
let ticking: ReturnType<typeof setInterval> | undefined;

const settings = () => pluginSettings<{ work: number; break: number; profile: string; }>(NAME);
const lengthOf = (phase: Phase) => Math.max(1, settings()[phase]) * MINUTE;

function change(next: TimerState | null) {
    timer.set(next);
    void set(KEY, next).catch(error => logger.error("Impossible d'enregistrer le minuteur", error));
}

function start() {
    const profile = Settings.xcordProfiles.find(entry => entry.id === settings().profile);
    const before = profile && enabledPlugins();
    // Saved first: the profile may ask for a restart, and the timer has to survive it.
    change({ phase: "work", endsAt: Date.now() + lengthOf("work"), before });
    if (profile) applyProfile(profile);
}

function stop() {
    const before = timer.get()?.before;
    change(null);
    if (before) applyProfile({ id: "before-timer", name: "Avant le minuteur", plugins: before });
}

function togglePause() {
    const current = timer.get();
    if (!current) return;
    if (current.left != null) change({ ...current, endsAt: Date.now() + current.left, left: undefined });
    else change({ ...current, left: Math.max(0, current.endsAt - Date.now()) });
}

function nextPhase() {
    const current = timer.get();
    if (!current) return;
    const phase: Phase = current.phase === "work" ? "break" : "work";
    change({ ...current, phase, endsAt: Date.now() + lengthOf(phase), left: undefined });
}

function tick() {
    const current = timer.get();
    if (!current || current.left != null || current.endsAt > Date.now()) return;

    nextPhase();
    const resting = timer.get()?.phase === "break";
    void showNotification({
        title: resting ? "C'est la pause" : "On reprend",
        body: resting ? `${settings().break} min de repos.` : `${settings().work} min de travail.`
    });
}

const useCardState = (): CardState => timer.use() ? "show" : "ready";

function Card() {
    const current = timer.use();
    const { xcordProfiles } = useSettings(["xcordProfiles", `plugins.${NAME}.profile`]);
    const paused = current?.left != null;
    const now = useNow(current && !paused ? 1000 : null);
    const options = settings();

    if (!current) {
        return (
            <Widget
                label="Minuteur"
                lead={<span className="xcord-w-lead"><Icon d={Icons.timer} size={20} /></span>}
                title="Minuteur"
                subtitle={`${options.work} min de travail, ${options.break} min de pause`}
                actions={<IconButton d={Icons.play} label="Démarrer" onClick={start} />}
            >
                {xcordProfiles.length > 0 && (
                    <label className="xcord-timer-profile">
                        Profil pendant le minuteur
                        <select value={options.profile} onChange={event => { options.profile = event.currentTarget.value; }}>
                            <option value="">Aucun</option>
                            {xcordProfiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
                        </select>
                    </label>
                )}
            </Widget>
        );
    }

    const left = Math.max(0, current.left ?? current.endsAt - now);
    const done = Math.min(100, 100 - left / lengthOf(current.phase) * 100);

    return (
        <Widget
            label="Minuteur"
            lead={<span className="xcord-w-lead"><Icon d={Icons.timer} size={20} /></span>}
            title={<span className="xcord-timer-clock">{formatClock(left)}</span>}
            subtitle={paused ? "En pause" : current.phase === "work" ? "Travail" : "Repos"}
            actions={<>
                <IconButton d={paused ? Icons.play : Icons.pause} label={paused ? "Reprendre" : "Mettre en pause"} onClick={togglePause} />
                <IconButton d={Icons.skip} label={current.phase === "work" ? "Passer au repos" : "Passer au travail"} onClick={nextPhase} />
                <IconButton d={Icons.stop} label="Arrêter" onClick={stop} />
            </>}
        >
            <div className="xcord-w-progress" role="progressbar" aria-label="Avancement" aria-valuenow={Math.round(done)}><i style={{ width: `${done}%` }} /></div>
        </Widget>
    );
}

export default definePlugin({
    name: NAME,
    title: "Minuteur",
    description: "Alterne travail et pause avec une barre et une notification. Il peut activer un de tes profils, puis remettre tes plugins à l'arrêt.",
    category: "widgets",
    enabledByDefault: true,
    settings: {
        work: { type: "number", label: "Travail (minutes)", default: 25, min: 1, max: 180 },
        break: { type: "number", label: "Pause (minutes)", default: 5, min: 1, max: 60 }
    },

    start() {
        void get<TimerState | null>(KEY).then(stored => {
            if (!stored) return;
            timer.set(stored);
            // It ended while Discord was closed.
            if (stored.left == null && stored.endsAt < Date.now()) stop();
        }).catch(error => logger.error("Impossible de charger le minuteur", error));

        ticking = setInterval(tick, 1000);
        addAccountCard({ id: NAME, title: "Minuteur", icon: Icons.timer, order: 25, useCardState, Card });
    },

    stop() {
        clearInterval(ticking);
        removeAccountCard(NAME);
    }
});
