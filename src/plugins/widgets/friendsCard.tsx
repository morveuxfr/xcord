/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addAccountCard, type CardState, removeAccountCard } from "@api/AccountPanel";
import { Settings, useSettings } from "@api/Settings";
import { Button } from "@components/Button";
import { Heading } from "@components/Heading";
import { fold } from "@components/xcord/ui";
import { openPrivateChannel } from "@utils/discord";
import { ModalSize, openModal } from "@utils/modal";
import type { Activity, RenderModalProps } from "@vencord/discord-types";
import { ChannelStore, PresenceStore, RelationshipStore, UserStore, useState, useStateFromStores } from "@webpack/common";

import { definePlugin } from "../types";
import { Modal, ModalBody, ModalTitle } from "../ui";
import { DM, IconButton, Icons, nameOf, UserAvatar } from "./shared";

const NAME = "FriendsCard";
const SHOWN_FRIENDS = 5;

/** What someone is doing, in one line. Custom statuses (type 4) are left out. */
export function describeActivity(activities: Activity[]) {
    const activity = activities.find(entry => entry.type !== 4);
    if (!activity) return null;
    if (activity.type === 2) return `Écoute ${activity.details || activity.name}${activity.state ? ` · ${activity.state.split(";")[0]}` : ""}`;
    if (activity.type === 1) return `Diffuse ${activity.details || activity.name}`;
    if (activity.type === 3) return `Regarde ${activity.details || activity.name}`;
    if (activity.type === 5) return `Compétition : ${activity.name}`;
    return `Joue à ${activity.name}`;
}

/** Chosen friends, or the ones from the most recent conversations. */
function candidates(favorites: string[]) {
    if (favorites.length) return favorites.filter(id => RelationshipStore.isFriend(id));
    return ChannelStore.getSortedPrivateChannels()
        .filter(channel => channel.type === DM && RelationshipStore.isFriend(channel.recipients[0]))
        .slice(0, 12)
        .map(channel => channel.recipients[0]);
}

function useOnline() {
    const { xcordFavoriteFriends } = useSettings(["xcordFavoriteFriends"]);
    const online = useStateFromStores(
        [PresenceStore, ChannelStore, RelationshipStore],
        () => candidates(xcordFavoriteFriends).filter(id => PresenceStore.getStatus(id) !== "offline"),
        [xcordFavoriteFriends],
        (a, b) => a.join() === b.join()
    );
    return { online, chosen: xcordFavoriteFriends.length > 0 };
}

const useCardState = (): CardState => "ready";

function FriendPicker({ transitionState, onClose }: RenderModalProps) {
    const [query, setQuery] = useState("");
    const { xcordFavoriteFriends: favorites } = useSettings(["xcordFavoriteFriends"]);
    const friends = RelationshipStore.getFriendIDs()
        .map(id => UserStore.getUser(id))
        .filter(user => user && fold(`${nameOf(user)} ${user.username}`).includes(fold(query)))
        .sort((a, b) => nameOf(a).localeCompare(nameOf(b), "fr"));

    return (
        <Modal transitionState={transitionState} size={ModalSize.SMALL}>
            <ModalTitle><Heading>Amis à suivre</Heading></ModalTitle>
            <ModalBody>
                <div className="xcord-friends-picker">
                    <input className="xcord-w-input" type="search" value={query} placeholder="Chercher un ami" aria-label="Chercher un ami" onChange={event => setQuery(event.currentTarget.value)} />
                    <div>
                        {friends.map(user => (
                            <label key={user.id}>
                                <UserAvatar user={user} size={28} />
                                <span>{nameOf(user)}</span>
                                <input
                                    type="checkbox"
                                    checked={favorites.includes(user.id)}
                                    onChange={event => {
                                        const rest = Settings.xcordFavoriteFriends.filter(id => id !== user.id);
                                        Settings.xcordFavoriteFriends = event.currentTarget.checked ? [...rest, user.id] : rest;
                                    }}
                                />
                            </label>
                        ))}
                        {!friends.length && <p>Aucun ami trouvé.</p>}
                    </div>
                    <Button size="small" onClick={onClose}>Terminé</Button>
                </div>
            </ModalBody>
        </Modal>
    );
}

function Friend({ id }: { id: string; }) {
    const status = useStateFromStores([PresenceStore], () => PresenceStore.getStatus(id), [id]);
    const activity = useStateFromStores([PresenceStore], () => describeActivity(PresenceStore.getActivities(id)), [id]);
    const user = UserStore.getUser(id);

    return (
        <button type="button" className="xcord-friend" title={`Écrire à ${nameOf(user)}`} onClick={() => openPrivateChannel(id)}>
            <UserAvatar user={user} size={28} status={status} />
            <span>
                <strong>{nameOf(user)}</strong>
                {activity && <span>{activity}</span>}
            </span>
        </button>
    );
}

function Card() {
    const { online, chosen } = useOnline();
    return (
        <section className="xcord-w" aria-label="Amis en ligne">
            <div className="xcord-w-head">
                <span>{chosen ? "Amis suivis en ligne" : "Amis récents en ligne"} · {online.length}</span>
                <IconButton d={Icons.edit} label="Choisir les amis à suivre" onClick={() => openModal(props => <FriendPicker {...props} />)} />
            </div>
            {online.slice(0, SHOWN_FRIENDS).map(id => <Friend key={id} id={id} />)}
            {!online.length && <p className="xcord-w-empty">Personne en ligne pour l'instant.</p>}
        </section>
    );
}

export default definePlugin({
    name: NAME,
    title: "Amis en ligne",
    description: "Les amis que tu choisis, avec leur jeu ou leur musique. Un clic ouvre le MP. Sans choix, ce sont ceux de tes conversations récentes.",
    category: "widgets",
    enabledByDefault: true,

    start: () => addAccountCard({ id: NAME, title: "Amis en ligne", icon: Icons.friends, order: 80, useCardState, Card }),
    stop: () => removeAccountCard(NAME)
});
