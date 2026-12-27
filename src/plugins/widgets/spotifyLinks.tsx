/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addMessageAccessory, removeMessageAccessory } from "@api/MessageAccessories";
import type { Message } from "@vencord/discord-types";
import { showToast, SpotifyStore, useState, useStateFromStores } from "@webpack/common";

import { Icon, SPOTIFY, spotify } from "../spotifyPlayer";
import { definePlugin } from "../types";

const NAME = "SpotifyLinks";
const KINDS = { track: "Titre", album: "Album", playlist: "Playlist" } as const;

/** The first Spotify link of a message. */
export function parseSpotifyLink(content = "") {
    const found = /https:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(track|album|playlist)\/([A-Za-z0-9]{22})/.exec(content);
    return found && { kind: found[1] as keyof typeof KINDS, id: found[2] };
}

function LinkCard({ message }: { message?: Message; }) {
    const [busy, setBusy] = useState(false);
    const premium = useStateFromStores([SpotifyStore], () => !!SpotifyStore.getActiveSocketAndDevice()?.socket.isPremium);
    const link = parseSpotifyLink(message?.content);
    // Without Premium the buttons would do nothing: Discord's own preview stays.
    if (!link || !premium) return null;

    const embed: any = message!.embeds?.find((entry: any) => entry.url?.includes(link.id));
    const uri = `spotify:${link.kind}:${link.id}`;
    const cover = embed?.thumbnail?.proxyURL ?? embed?.thumbnail?.url;

    const run = async (action: () => Promise<boolean>, done: string) => {
        setBusy(true);
        if (await action()) showToast({ text: done, variant: "success" });
        setBusy(false);
    };

    return (
        <div className="xcord-splink">
            {cover ? <img src={cover} alt="" /> : <span className="xcord-splink-logo"><Icon d={SPOTIFY} size={24} /></span>}
            <div>
                <strong>{embed?.rawTitle || `${KINDS[link.kind]} Spotify`}</strong>
                <span>{embed?.rawDescription || KINDS[link.kind]}</span>
                <div className="xcord-w-buttons">
                    <button type="button" className="xcord-w-btn xcord-splink-play" disabled={busy} onClick={() => void run(() => spotify("PUT", "play", {}, link.kind === "track" ? { uris: [uri] } : { context_uri: uri }), "Lecture lancée")}>Lire</button>
                    {link.kind === "track" && (
                        <button type="button" className="xcord-w-btn" disabled={busy} onClick={() => void run(() => spotify("POST", "queue", { uri }), "Ajouté à la file")}>Ajouter à la file</button>
                    )}
                </div>
            </div>
        </div>
    );
}

export default definePlugin({
    name: NAME,
    title: "Liens Spotify",
    description: "Un lien Spotify dans la conversation devient une carte avec « Lire » et « Ajouter à la file ». Demande Spotify Premium et Spotify ouvert.",
    category: "widgets",
    enabledByDefault: true,

    start: () => addMessageAccessory("xcord-spotify-link", props => <LinkCard message={props.message} />),
    stop: () => removeMessageAccessory("xcord-spotify-link")
});
