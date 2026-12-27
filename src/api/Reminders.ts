/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { get, set } from "@api/DataStore";
import { showNotification } from "@api/Notifications";
import { Logger } from "@utils/Logger";
import type { Message } from "@vencord/discord-types";
import { ChannelStore, NavigationRouter, useEffect, useState } from "@webpack/common";

const logger = new Logger("xCord:Reminders", "#5865f2");
const KEY = "xcord-reminders";
const CHANGE_EVENT = "xcord-reminders-change";
const CHECK_INTERVAL = 20_000;
const MAX_PREVIEW = 240;

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;

export interface Reminder {
    id: string;
    channelId: string;
    messageId: string;
    guildId?: string;
    author: string;
    preview: string;
    /** When to bring the message back. */
    at: number;
    /** The reminder went off and waits in the Inbox. */
    fired?: boolean;
}

let reminders: Reminder[] = [];
let timer: ReturnType<typeof setInterval> | undefined;

// Every change waits for the saved list, so an early one cannot overwrite it.
const loaded = get<Reminder[]>(KEY)
    .then(stored => {
        if (Array.isArray(stored)) reminders = stored;
        window.dispatchEvent(new Event(CHANGE_EVENT));
    })
    .catch(error => logger.error("Impossible de charger les rappels", error));

async function change(updater: (current: Reminder[]) => Reminder[]) {
    await loaded;
    reminders = updater(reminders);
    window.dispatchEvent(new Event(CHANGE_EVENT));
    await set(KEY, reminders);
}

export function tomorrowMorning(now = Date.now()) {
    const date = new Date(now);
    date.setDate(date.getDate() + 1);
    date.setHours(9, 0, 0, 0);
    return date.getTime();
}

export function formatWhen(at: number, now = Date.now()) {
    const date = new Date(at);
    const time = date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    if (date.toDateString() === new Date(now).toDateString()) return `aujourd'hui à ${time}`;
    if (date.toDateString() === new Date(tomorrowMorning(now)).toDateString()) return `demain à ${time}`;
    return `le ${date.toLocaleDateString("fr-FR", { day: "numeric", month: "long" })} à ${time}`;
}

/** Splits what is due now from the rest, and marks it as gone off. */
export function takeDue(list: Reminder[], now = Date.now()) {
    const due = list.filter(reminder => !reminder.fired && reminder.at <= now);
    return { due, next: due.length ? list.map(reminder => due.includes(reminder) ? { ...reminder, fired: true } : reminder) : list };
}

export function addReminder(message: Message, at: number) {
    const channel = ChannelStore.getChannel(message.channel_id);
    const author: any = message.author ?? {};

    return change(current => [...current, {
        id: `${message.id}-${Date.now()}`,
        channelId: message.channel_id,
        messageId: message.id,
        guildId: channel?.guild_id || undefined,
        author: author.globalName || author.username || "Message",
        preview: message.content?.slice(0, MAX_PREVIEW) || "Message sans texte",
        at
    }]);
}

export function removeReminders(ids: string[]) {
    return change(current => current.filter(reminder => !ids.includes(reminder.id)));
}

export function rescheduleReminder(id: string, at: number) {
    return change(current => current.map(reminder => reminder.id === id ? { ...reminder, at, fired: false } : reminder));
}

export function jumpToMessage({ guildId, channelId, messageId }: { guildId?: string; channelId: string; messageId?: string; }) {
    const guild = guildId ?? (ChannelStore.getChannel(channelId)?.guild_id || "@me");
    NavigationRouter.transitionTo(`/channels/${guild}/${channelId}${messageId ? `/${messageId}` : ""}`);
}

async function check() {
    await loaded;
    const { due } = takeDue(reminders);
    if (!due.length) return;

    await change(current => takeDue(current).next);
    for (const reminder of due) {
        void showNotification({
            title: `Rappel · ${reminder.author}`,
            body: reminder.preview,
            permanent: true,
            onClick: () => jumpToMessage(reminder)
        });
    }
}

const runCheck = () => void check().catch(error => logger.error("Impossible de vérifier les rappels", error));

export function startReminders() {
    clearInterval(timer);
    timer = setInterval(runCheck, CHECK_INTERVAL);
    runCheck();
}

export function stopReminders() {
    clearInterval(timer);
    timer = undefined;
}

export function useReminders() {
    const [value, setValue] = useState(reminders);

    useEffect(() => {
        const sync = () => setValue(reminders);
        sync();
        window.addEventListener(CHANGE_EVENT, sync);
        return () => window.removeEventListener(CHANGE_EVENT, sync);
    }, []);

    return value;
}
