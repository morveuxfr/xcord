/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addContextMenuPatch, type NavContextMenuPatchCallback, removeContextMenuPatch } from "@api/ContextMenu";
import { PlusIcon } from "@components/Icons";
import type { Guild, Message } from "@vencord/discord-types";
import { Constants, EmojiStore, GuildStore, Menu, PermissionsBits, PermissionStore, React, RestAPI, showToast } from "@webpack/common";

import { definePlugin } from "./types";

interface EmojiSource {
    id: string;
    name: string;
    animated: boolean;
}

/** Discord refuses anything heavier. */
const MAX_BYTES = 256 * 1024;

const copying = new Set<string>();

async function download({ id, animated }: EmojiSource) {
    const url = `https://cdn.discordapp.com/emojis/${id}.${animated ? "gif" : "png"}`;

    // The original first, then smaller and smaller.
    for (const size of ["", "?size=128", "?size=96", "?size=64"]) {
        const res = await fetch(url + size);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        if (blob.size <= MAX_BYTES) return blob;
    }

    throw new Error("Too heavy");
}

const toDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
});

async function copyTo(guild: Guild, emoji: EmojiSource) {
    const key = `${guild.id}-${emoji.id}`;
    if (copying.has(key)) return;
    copying.add(key);

    try {
        const image = await toDataUrl(await download(emoji));
        await RestAPI.post({ url: Constants.Endpoints.GUILD_EMOJIS(guild.id), body: { name: emoji.name, image } });
        showToast({ text: `:${emoji.name}: ajouté à ${guild.name}`, variant: "success" });
    } catch (error: any) {
        // Discord says why in the user's language: no slot left, missing permission…
        showToast({ text: error?.body?.message || "Impossible de copier cet emoji", variant: "critical" });
    } finally {
        copying.delete(key);
    }
}

function copyMenu(emoji: EmojiSource) {
    const guilds = GuildStore.getGuildsArray()
        .filter(guild => PermissionStore.can(PermissionsBits.CREATE_GUILD_EXPRESSIONS, guild))
        .sort((a, b) => a.name.localeCompare(b.name));

    return (
        <Menu.MenuGroup>
            <Menu.MenuItem id="xcord-copy-emoji" label="Copier l'emoji vers" icon={PlusIcon}>
                {guilds.length
                    ? guilds.map(guild => (
                        <Menu.MenuItem key={guild.id} id={`xcord-copy-emoji-${guild.id}`} label={guild.name} action={() => void copyTo(guild, emoji)} />
                    ))
                    : <Menu.MenuItem id="xcord-copy-emoji-none" label="Aucun serveur où tu peux en ajouter" disabled />}
            </Menu.MenuItem>
        </Menu.MenuGroup>
    );
}

function isAnimated(src?: string | null) {
    const url = src ? URL.parse(src) : null;
    return !!url && (url.pathname.endsWith(".gif") || url.searchParams.get("animated") === "true");
}

interface MessageMenuProps {
    message?: Message;
    favoriteableId?: string;
    favoriteableType?: string;
    itemHref?: string;
    itemSrc?: string;
}

const messagePatch: NavContextMenuPatchCallback = (children, props: MessageMenuProps) => {
    const { message, favoriteableId: id, favoriteableType, itemHref, itemSrc } = props ?? {};
    if (!message || !id || favoriteableType !== "emoji") return;

    const [, tag, written] = new RegExp(`<(a?):(\\w+?)(?:~\\d+)?:${id}>`).exec(message.content) ?? [];
    const reaction = message.reactions?.find(({ emoji }) => emoji.id === id)?.emoji;
    const name = written ?? reaction?.name;
    if (!name) return;

    children.push(copyMenu({ id, name, animated: tag === "a" || !!reaction?.animated || isAnimated(itemHref ?? itemSrc) }));
};

const pickerPatch: NavContextMenuPatchCallback = (children, props: { target?: HTMLElement; }) => {
    const { id, name, type } = props?.target?.dataset ?? {};
    if (!id || !name || type !== "emoji") return;

    children.push(copyMenu({ id, name, animated: !!EmojiStore.getCustomEmojiById(id)?.animated }));
};

export default definePlugin({
    name: "EmojiCopy",
    title: "Copier un emoji",
    description: "Clic droit sur un emoji, puis « Copier l'emoji vers » : il s'ajoute au serveur choisi. Il faut avoir le droit d'y créer des emojis.",
    category: "messages",
    enabledByDefault: true,

    start() {
        addContextMenuPatch("message", messagePatch);
        addContextMenuPatch("expression-picker", pickerPatch);
    },

    stop() {
        removeContextMenuPatch("message", messagePatch);
        removeContextMenuPatch("expression-picker", pickerPatch);
    }
});
