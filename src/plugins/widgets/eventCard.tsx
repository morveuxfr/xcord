/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addAccountCard, type CardState, removeAccountCard } from "@api/AccountPanel";
import { formatWhen, HOUR } from "@api/Reminders";
import type { GuildScheduledEvent } from "@vencord/discord-types";
import { GuildScheduledEventStore, GuildStore, NavigationRouter, useStateFromStores } from "@webpack/common";

import { definePlugin } from "../types";
import { formatIn, Icon, Icons, useNow, Widget } from "./shared";

const NAME = "EventCard";
const WEEK = 7 * 24 * HOUR;
const SCHEDULED = 1;
const ACTIVE = 2;

const startOf = (event: GuildScheduledEvent) => new Date(event.scheduled_start_time).getTime();

/** The event going on now, or else the next one this week. */
export function nextEvent(events: GuildScheduledEvent[], now = Date.now()) {
    return events
        .filter(event => event.status === ACTIVE || event.status === SCHEDULED && startOf(event) > now - HOUR && startOf(event) < now + WEEK)
        .sort((a, b) => Number(b.status === ACTIVE) - Number(a.status === ACTIVE) || startOf(a) - startOf(b))[0];
}

const useNext = () => useStateFromStores(
    [GuildScheduledEventStore, GuildStore],
    () => nextEvent(Object.keys(GuildStore.getGuilds()).flatMap(id => GuildScheduledEventStore.getGuildScheduledEventsForGuild(id)))
);

function useCardState(): CardState {
    const event = useNext();
    const now = useNow(event ? 30_000 : null);
    if (!event) return null;
    return event.status === ACTIVE || startOf(event) - now < HOUR ? "show" : "ready";
}

function Card() {
    const event = useNext();
    const now = useNow(15_000);
    if (!event) return null;

    const at = startOf(event);
    const when = event.status === ACTIVE ? "en cours" : at - now < 12 * HOUR ? formatIn(at, now) : formatWhen(at, now);
    return (
        <Widget
            label="Prochain événement"
            lead={<span className="xcord-w-lead"><Icon d={Icons.event} size={20} /></span>}
            title={event.name}
            subtitle={`${GuildStore.getGuild(event.guild_id)?.name ?? "Serveur"} · ${when}`}
            onOpen={() => NavigationRouter.transitionTo(`/events/${event.guild_id}/${event.id}`)}
        />
    );
}

export default definePlugin({
    name: NAME,
    title: "Prochain événement",
    description: "Le prochain événement de tes serveurs dans les 7 jours. S'affiche tout seul dans la dernière heure, sinon il attend dans le dock.",
    category: "widgets",
    enabledByDefault: true,

    start: () => addAccountCard({ id: NAME, title: "Prochain événement", icon: Icons.event, order: 70, useCardState, Card }),
    stop: () => removeAccountCard(NAME)
});
