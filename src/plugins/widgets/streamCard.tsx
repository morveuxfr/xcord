/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addAccountCard, type CardState, removeAccountCard } from "@api/AccountPanel";
import { jumpToMessage } from "@api/Reminders";
import type { ApplicationStream } from "@vencord/discord-types";
import { findByCodeLazy } from "@webpack";
import { ApplicationStreamingStore, ChannelStore, PermissionsBits, PermissionStore, RelationshipStore, SelectedChannelStore, UserStore, useStateFromStores } from "@webpack/common";

import { definePlugin } from "../types";
import { channelName, Icons, isPrivate, nameOf, placeName, UserAvatar, VoiceChannelActions, Widget } from "./shared";

const NAME = "StreamCard";
const SHOWN_STREAMS = 3;

const watchStream = findByCodeLazy('type:"STREAM_WATCH"') as (stream: ApplicationStream) => void;

function canJoin(channelId: string) {
    const channel = ChannelStore.getChannel(channelId);
    return isPrivate(channel) || !!channel && PermissionStore.can(PermissionsBits.CONNECT, channel);
}

/** Friends sharing their screen, except the streams already being watched. */
function friendStreams() {
    return ApplicationStreamingStore.getAllApplicationStreams().filter(stream =>
        RelationshipStore.isFriend(stream.ownerId)
        && !ApplicationStreamingStore.getActiveStreamForApplicationStream(stream)
        && canJoin(stream.channelId)
    );
}

const useStreams = () => useStateFromStores(
    [ApplicationStreamingStore, RelationshipStore],
    friendStreams,
    [],
    (a, b) => a.length === b.length && a.every((stream, i) => stream.ownerId === b[i].ownerId && stream.channelId === b[i].channelId)
);

function useCardState(): CardState {
    return useStreams().length ? "show" : null;
}

function watch(stream: ApplicationStream) {
    if (SelectedChannelStore.getVoiceChannelId() !== stream.channelId) VoiceChannelActions.selectVoiceChannel(stream.channelId);
    watchStream(stream);
    jumpToMessage({ channelId: stream.channelId });
}

function Card() {
    const streams = useStreams();
    const voiceId = useStateFromStores([SelectedChannelStore], () => SelectedChannelStore.getVoiceChannelId());

    return (
        <>
            {streams.slice(0, SHOWN_STREAMS).map(stream => {
                const user = UserStore.getUser(stream.ownerId);
                const channel = ChannelStore.getChannel(stream.channelId);
                return (
                    <Widget
                        key={stream.ownerId}
                        label={`Stream de ${nameOf(user)}`}
                        lead={<UserAvatar user={user} size={36} />}
                        title={<>{nameOf(user)} <b className="xcord-w-live">En direct</b></>}
                        subtitle={[channelName(channel), placeName(channel)].filter(Boolean).join(" · ")}
                        actions={
                            <button type="button" className="xcord-w-btn xcord-w-primary" title={voiceId === stream.channelId ? undefined : "Tu rejoindras son salon vocal"} onClick={() => watch(stream)}>
                                Regarder
                            </button>
                        }
                    />
                );
            })}
        </>
    );
}

export default definePlugin({
    name: NAME,
    title: "Streams de tes amis",
    description: "Quand un ami partage son écran en vocal : son nom, le salon et un bouton pour regarder. Regarder te fait entrer dans son salon.",
    category: "widgets",
    enabledByDefault: true,

    start: () => addAccountCard({ id: NAME, title: "Streams de tes amis", icon: Icons.screen, order: 30, useCardState, Card }),
    stop: () => removeAccountCard(NAME)
});
