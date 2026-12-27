/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addMessageDecoration, removeMessageDecoration } from "@api/MessageDecorations";
import ErrorBoundary from "@components/ErrorBoundary";
import type { User } from "@vencord/discord-types";
import { findStoreLazy } from "@webpack";
import { GuildMemberStore, GuildStore, PresenceStore, useEffect, useLayoutEffect, useRef, UserProfileStore, UserStore, useState } from "@webpack/common";

import { PlatformNames } from "../platformIndicator";
import { definePlugin } from "../types";
import { getUserNote } from "../userNotes";
import { createSignal, mount, nameOf, UserAvatar } from "./shared";

const NAME = "HoverCard";
const DELAY = 400;
const SHOWN_GUILDS = 4;

const NoteStore = findStoreLazy("NoteStore") as { getNote(userId: string): { note?: string; } | undefined; };

const hovered = createSignal<{ user: User; rect: DOMRect; } | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;
let unmount: (() => void) | undefined;

function hide() {
    clearTimeout(timer);
    if (hovered.get()) hovered.set(null);
}

/** Servers both are in. Without the full profile, only the ones where Discord has already seen this person. */
function sharedGuilds(userId: string) {
    const known = UserProfileStore.getMutualGuilds(userId)?.map(entry => entry.guild.id) ?? GuildMemberStore.memberOf(userId);
    return known.map(id => GuildStore.getGuild(id)?.name).filter(Boolean) as string[];
}

function HoverCard() {
    const current = hovered.use();
    const box = useRef<HTMLDivElement>(null);
    const [top, setTop] = useState(0);

    useLayoutEffect(() => {
        if (!current || !box.current) return;
        const { height } = box.current.getBoundingClientRect();
        const below = current.rect.bottom + 6;
        setTop(below + height > window.innerHeight - 8 ? Math.max(8, current.rect.top - height - 6) : below);
    }, [current]);

    if (!current) return null;
    const { user, rect } = current;
    const platforms = Object.keys(PresenceStore.getClientStatus(user.id) ?? {}).map(platform => PlatformNames[platform as keyof typeof PlatformNames] ?? platform);
    const note = getUserNote(user.id) || NoteStore.getNote(user.id)?.note;
    const guilds = user.id === UserStore.getCurrentUser()?.id ? [] : sharedGuilds(user.id);

    return (
        <div ref={box} className="xcord-hover" role="tooltip" style={{ top, left: Math.min(rect.left, window.innerWidth - 288) }}>
            <div className="xcord-hover-head">
                <UserAvatar user={user} size={40} status={PresenceStore.getStatus(user.id)} />
                <div>
                    <strong>{nameOf(user)}</strong>
                    <span>{user.username}</span>
                </div>
            </div>
            <dl>
                {platforms.length > 0 && <><dt>Appareil</dt><dd>{platforms.join(", ")}</dd></>}
                {note && <><dt>Ta note</dt><dd>{note}</dd></>}
                {guilds.length > 0 && <><dt>En commun</dt><dd>{guilds.slice(0, SHOWN_GUILDS).join(", ")}{guilds.length > SHOWN_GUILDS && ` et ${guilds.length - SHOWN_GUILDS} autres`}</dd></>}
            </dl>
        </div>
    );
}

/** Invisible, next to the name: it listens to the header Discord drew around it. */
function Anchor({ user }: { user: User; }) {
    const ref = useRef<HTMLSpanElement>(null);

    useEffect(() => {
        let header = ref.current?.parentElement;
        for (let i = 0; i < 4 && header && !header.querySelector("[class*='username_']"); i++) header = header.parentElement;
        if (!header) return;

        const onOver = (event: MouseEvent) => {
            const name = (event.target as Element).closest?.("[class*='username_']");
            if (!name) return hide();
            clearTimeout(timer);
            timer = setTimeout(() => hovered.set({ user, rect: name.getBoundingClientRect() }), DELAY);
        };
        header.addEventListener("mouseover", onOver);
        header.addEventListener("mouseleave", hide);
        return () => {
            header.removeEventListener("mouseover", onOver);
            header.removeEventListener("mouseleave", hide);
        };
    }, [user.id]);

    return <span ref={ref} hidden />;
}

export default definePlugin({
    name: NAME,
    title: "Fiche au survol",
    description: "Reste sur un pseudo dans la conversation : ta note, son appareil et vos serveurs en commun, sans ouvrir son profil.",
    category: "widgets",
    enabledByDefault: true,

    start() {
        addMessageDecoration("xcord-hover-card", props => props.message?.author ? <Anchor user={UserStore.getUser(props.message.author.id) ?? props.message.author} /> : null);
        unmount = mount(<ErrorBoundary noop><HoverCard /></ErrorBoundary>);
        document.addEventListener("mousedown", hide, true);
        document.addEventListener("scroll", hide, true);
    },

    stop() {
        removeMessageDecoration("xcord-hover-card");
        document.removeEventListener("mousedown", hide, true);
        document.removeEventListener("scroll", hide, true);
        hide();
        unmount?.();
    }
});
