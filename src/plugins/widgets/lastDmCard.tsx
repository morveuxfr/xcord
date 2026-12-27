/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addAccountCard, type CardState, removeAccountCard } from "@api/AccountPanel";
import { jumpToMessage } from "@api/Reminders";
import { sendMessage } from "@utils/discord";
import type { Message } from "@vencord/discord-types";
import { ChannelStore, FluxDispatcher, MessageRequestStore, ReadStateStore, RelationshipStore, SelectedChannelStore, StreamerModeStore, UserGuildSettingsStore, UserStore, useState, useStateFromStores } from "@webpack/common";

import { definePlugin } from "../types";
import { sideChannel } from "./dmSidePanel";
import { channelName, createSignal, GROUP_DM, IconButton, Icons, isPrivate, markRead, nameOf, UserAvatar, Widget } from "./shared";

const NAME = "LastDmCard";

interface LastDm {
    channelId: string;
    messageId: string;
    authorId: string;
    text: string;
}

const last = createSignal<LastDm | null>(null);

function onMessage({ channelId, message, optimistic }: { channelId: string; message: Message; optimistic?: boolean; }) {
    if (optimistic || !message.author) return;
    const channel = ChannelStore.getChannel(channelId);
    const authorId = message.author.id;
    if (!isPrivate(channel) || authorId === UserStore.getCurrentUser()?.id) return;
    if (RelationshipStore.isBlocked(authorId) || RelationshipStore.isIgnored(authorId)) return;
    if (UserGuildSettingsStore.isChannelMuted(null as any, channelId) || MessageRequestStore.isMessageRequest(channelId)) return;
    // Already on screen.
    if (SelectedChannelStore.getChannelId() === channelId || sideChannel.get() === channelId) return;

    last.set({ channelId, messageId: message.id, authorId, text: message.content?.slice(0, 200) || "Pièce jointe" });
}

function useCardState(): CardState {
    const dm = last.use();
    const unread = useStateFromStores([ReadStateStore], () => !!dm && ReadStateStore.hasUnread(dm.channelId), [dm]);
    return dm && unread ? "show" : null;
}

function Card() {
    const dm = last.use();
    const [reply, setReply] = useState("");
    const hidden = useStateFromStores([StreamerModeStore], () => StreamerModeStore.enabled);
    if (!dm) return null;

    const channel = ChannelStore.getChannel(dm.channelId);
    const author = UserStore.getUser(dm.authorId);
    const done = () => {
        markRead(dm.channelId, dm.messageId);
        last.set(null);
    };

    return (
        <Widget
            label="Dernier message privé"
            lead={<UserAvatar user={author} size={36} />}
            title={channel?.type === GROUP_DM ? `${nameOf(author)} · ${channelName(channel)}` : nameOf(author)}
            subtitle={hidden ? "Message masqué (mode streamer)" : dm.text}
            onOpen={() => jumpToMessage({ channelId: dm.channelId })}
            actions={<IconButton d={Icons.close} label="Marquer comme lu" onClick={done} />}
        >
            <form
                className="xcord-w-form"
                onSubmit={event => {
                    event.preventDefault();
                    if (!reply.trim()) return;
                    // Without waiting for the channel: it is only loaded once it is opened.
                    void sendMessage(dm.channelId, { content: reply.trim() }, false);
                    setReply("");
                    done();
                }}
            >
                <input
                    className="xcord-w-input"
                    value={reply}
                    maxLength={2000}
                    placeholder="Répondre"
                    aria-label={`Répondre à ${nameOf(author)}`}
                    onChange={event => setReply(event.currentTarget.value)}
                />
                <IconButton d={Icons.reply} label="Envoyer" disabled={!reply.trim()} onClick={event => event.currentTarget.form?.requestSubmit()} />
            </form>
        </Widget>
    );
}

export default definePlugin({
    name: NAME,
    title: "Dernier MP",
    description: "Le dernier message privé reçu, avec un champ pour répondre sans changer de salon. Rien pour les conversations en sourdine.",
    category: "widgets",
    enabledByDefault: true,

    start() {
        FluxDispatcher.subscribe("MESSAGE_CREATE", onMessage);
        addAccountCard({ id: NAME, title: "Dernier MP", icon: Icons.message, order: 40, useCardState, Card });
    },

    stop() {
        FluxDispatcher.unsubscribe("MESSAGE_CREATE", onMessage);
        removeAccountCard(NAME);
        last.set(null);
    }
});
