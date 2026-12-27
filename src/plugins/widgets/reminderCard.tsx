/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addAccountCard, type CardState, removeAccountCard } from "@api/AccountPanel";
import { formatWhen, HOUR, jumpToMessage, type Reminder, removeReminders, rescheduleReminder, useReminders } from "@api/Reminders";

import { definePlugin } from "../types";
import { formatIn, Icon, Icons, useNow, Widget } from "./shared";

const NAME = "ReminderCard";

/** The one that waits for the longest, or else the next one. */
export function nextReminder(list: Reminder[]) {
    return [...list].sort((a, b) => Number(!!b.fired) - Number(!!a.fired) || a.at - b.at)[0];
}

function useCardState(): CardState {
    const next = nextReminder(useReminders());
    const now = useNow(next ? 30_000 : null);
    if (!next) return null;
    return next.fired || next.at - now < HOUR ? "show" : "ready";
}

function Card() {
    const next = nextReminder(useReminders());
    const now = useNow(15_000);
    if (!next) return null;

    return (
        <Widget
            label="Prochain rappel"
            lead={<span className="xcord-w-lead"><Icon d={Icons.clock} size={20} /></span>}
            title={next.preview}
            subtitle={`${next.author} · ${next.fired ? "c'est l'heure" : next.at - now < 24 * HOUR ? formatIn(next.at, now) : formatWhen(next.at, now)}`}
            onOpen={() => jumpToMessage(next)}
        >
            <div className="xcord-w-buttons">
                <button type="button" className="xcord-w-btn xcord-w-primary" onClick={() => void removeReminders([next.id])}>Terminé</button>
                <button type="button" className="xcord-w-btn" onClick={() => void rescheduleReminder(next.id, Date.now() + HOUR)}>Dans 1 h</button>
            </div>
        </Widget>
    );
}

export default definePlugin({
    name: NAME,
    title: "Prochain rappel",
    description: "Ton prochain rappel avec un compte à rebours. S'affiche tout seul dans la dernière heure, sinon il attend dans le dock.",
    category: "widgets",
    enabledByDefault: true,

    start: () => addAccountCard({ id: NAME, title: "Prochain rappel", icon: Icons.clock, order: 50, useCardState, Card }),
    stop: () => removeAccountCard(NAME)
});
