/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addAccountCard, type CardState, removeAccountCard } from "@api/AccountPanel";
import { jumpToMessage } from "@api/Reminders";
import type { User } from "@vencord/discord-types";
import { ChannelStore, FluxDispatcher, MediaEngineStore, SelectedChannelStore, UserStore, useState, useStateFromStores, VoiceStateStore } from "@webpack/common";

import { pluginSettings } from "../index";
import { definePlugin } from "../types";
import { AudioActions, channelName, formatClock, Icon, IconButton, Icons, nameOf, placeName, SpeakingStore, useNow, UserAvatar, VoiceChannelActions, Widget } from "./shared";

const NAME = "VoiceCard";
const SHOWN_AVATARS = 7;
const MUTED = "M12 2a4 4 0 0 1 4 4v4.200l-7.700-7.700A4 4 0 0 1 12 2ZM3.700 2.300l18 18-1.400 1.400-4.200-4.200a7 7 0 0 1-3.100 1.400V22h-2v-3.100A7 7 0 0 1 5 12h2a5 5 0 0 0 7.600 4.200l-1.500-1.500A4 4 0 0 1 8 11V9.400L2.300 3.700l1.400-1.400Z";

let since = 0;

// A volume slider that sounds even: Discord stores the amplitude, and shows the loudness.
export function toAmplitude(percent: number) {
    if (percent <= 0) return 0;
    const db = percent > 100 ? (percent - 100) / 100 * 6 : percent / 100 * 50 - 50;
    return 100 * 10 ** (db / 20);
}

export function toPercent(amplitude: number) {
    if (amplitude <= 0) return 0;
    const db = 20 * Math.log10(amplitude / 100);
    return Math.max(0, Math.round(db > 0 ? 100 + db / 6 * 100 : (db + 50) / 50 * 100));
}

function onVoiceSelect({ channelId, currentVoiceChannelId }: { channelId: string | null; currentVoiceChannelId?: string | null; }) {
    if (channelId !== currentVoiceChannelId) since = Date.now();
}

const useVoiceChannelId = () => useStateFromStores([SelectedChannelStore], () => SelectedChannelStore.getVoiceChannelId());

function useCardState(): CardState {
    return useVoiceChannelId() ? "show" : null;
}

function Person({ user, muted }: { user: User; muted: boolean; }) {
    const speaking = useStateFromStores([SpeakingStore as any], () => SpeakingStore.isSpeaking(user.id), [user.id]);
    return (
        <span className="xcord-voice-person" title={`${nameOf(user)}${muted ? " (micro coupé)" : ""}`}>
            <UserAvatar user={user} size={28} speaking={speaking} />
            {muted && <span className="xcord-voice-muted"><Icon d={MUTED} size={12} /></span>}
        </span>
    );
}

function VolumeRow({ user }: { user: User; }) {
    const amplitude = useStateFromStores([MediaEngineStore], () => MediaEngineStore.getLocalVolume(user.id), [user.id]);
    const percent = toPercent(amplitude);

    return (
        <label className="xcord-w-slider">
            <span>{nameOf(user)}</span>
            <input
                type="range"
                min={0}
                max={200}
                value={percent}
                style={{ "--fill": `${percent / 2}%` } as React.CSSProperties}
                aria-valuetext={`${percent} %`}
                onChange={event => AudioActions.setLocalVolume(user.id, toAmplitude(Number(event.currentTarget.value)))}
                onDoubleClick={() => AudioActions.setLocalVolume(user.id, 100)}
            />
            <output>{percent} %</output>
        </label>
    );
}

function Card() {
    const channelId = useVoiceChannelId();
    const settings = pluginSettings<{ mixer: boolean; }>(NAME);
    const [mixer, setMixer] = useState(settings.mixer);
    const now = useNow(1000);
    const people = useStateFromStores(
        [VoiceStateStore, UserStore],
        () => channelId ? Object.values(VoiceStateStore.getVoiceStatesForChannel(channelId)).map(voice => ({
            user: UserStore.getUser(voice.userId),
            muted: voice.selfMute || voice.mute || voice.selfDeaf || voice.deaf
        })).filter(person => person.user) : [],
        [channelId],
        (a, b) => a.length === b.length && a.every((person, i) => person.user === b[i].user && person.muted === b[i].muted)
    );

    if (!channelId) return null;
    const channel = ChannelStore.getChannel(channelId);
    const me = UserStore.getCurrentUser()?.id;
    const others = people.filter(({ user }) => user.id !== me);

    return (
        <Widget
            label="Salon vocal"
            lead={<span className="xcord-w-lead xcord-voice-lead"><Icon d={Icons.voice} size={20} /></span>}
            title={channelName(channel)}
            subtitle={[placeName(channel), since ? formatClock(now - since) : ""].filter(Boolean).join(" · ")}
            onOpen={() => jumpToMessage({ channelId })}
            actions={<>
                {others.length > 0 && <IconButton d={Icons.mixer} label="Volume de chacun" pressed={mixer} onClick={() => { settings.mixer = !mixer; setMixer(!mixer); }} />}
                <IconButton d={Icons.leave} label="Quitter le vocal" danger onClick={() => VoiceChannelActions.selectVoiceChannel(null)} />
            </>}
        >
            <div className="xcord-voice-people">
                {people.slice(0, SHOWN_AVATARS).map(({ user, muted }) => <Person key={user.id} user={user} muted={muted} />)}
                {people.length > SHOWN_AVATARS && <span className="xcord-w-more">+{people.length - SHOWN_AVATARS}</span>}
            </div>
            {mixer && others.length > 0 && (
                <div className="xcord-voice-mixer">{others.map(({ user }) => <VolumeRow key={user.id} user={user} />)}</div>
            )}
        </Widget>
    );
}

export default definePlugin({
    name: NAME,
    title: "Carte vocal et mixeur",
    description: "Au-dessus de ton profil quand tu es en vocal : le salon, la durée, qui parle, le volume de chacun et un bouton pour quitter.",
    category: "widgets",
    enabledByDefault: true,
    settings: {
        mixer: { type: "boolean", label: "Mixeur ouvert", description: "Montre un curseur de volume par personne. Un double-clic remet 100 %.", default: false }
    },

    start() {
        FluxDispatcher.subscribe("VOICE_CHANNEL_SELECT", onVoiceSelect);
        addAccountCard({ id: NAME, title: "Salon vocal", icon: Icons.voice, order: 10, useCardState, Card });
    },

    stop() {
        FluxDispatcher.unsubscribe("VOICE_CHANNEL_SELECT", onVoiceSelect);
        removeAccountCard(NAME);
    }
});
