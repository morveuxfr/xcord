/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./emojiCopy.css";

import { addContextMenuPatch, type NavContextMenuPatchCallback, removeContextMenuPatch } from "@api/ContextMenu";
import { PlusIcon } from "@components/Icons";
import type { Message, StickerItem } from "@vencord/discord-types";
import type { SoundboardSound } from "@vencord/discord-types/src/stores/SoundboardStore";
import { EmojiStore, GuildStore, Menu, PermissionsBits, PermissionStore, React, StickersStore } from "@webpack/common";

import { definePlugin } from "../types";
import { type CopyItem, emojiItem, imageItem, isDiscordSticker, isLottie, soundItem, stickerItem } from "./copy";
import { openCopyModal } from "./CopyModal";

function copyMenu(id: string, label: string, item: CopyItem) {
    const guilds = GuildStore.getGuildsArray()
        .filter(guild => PermissionStore.can(PermissionsBits.CREATE_GUILD_EXPRESSIONS, guild))
        .sort((a, b) => a.name.localeCompare(b.name));

    return (
        <Menu.MenuGroup>
            <Menu.MenuItem id={id} label={label} icon={PlusIcon}>
                {guilds.length
                    ? guilds.map(guild => (
                        <Menu.MenuItem key={guild.id} id={`${id}-${guild.id}`} label={guild.name} action={() => openCopyModal(item, guild)} />
                    ))
                    : <Menu.MenuItem id={`${id}-none`} label="Aucun serveur où tu peux en ajouter" disabled />}
            </Menu.MenuItem>
        </Menu.MenuGroup>
    );
}

const emojiMenu = (id: string, name: string, animated: boolean) => copyMenu("xcord-copy-emoji", "Copier l'emoji vers", emojiItem(id, name, animated));

function stickerMenu(sticker: StickerItem) {
    if (isLottie(sticker) || isDiscordSticker(StickersStore.getStickerById(sticker.id))) return null;
    return copyMenu("xcord-copy-sticker", "Copier l'autocollant vers", stickerItem(sticker));
}

function isAnimated(src?: string | null) {
    const url = src ? URL.parse(src) : null;
    return !!url && (url.pathname.endsWith(".gif") || url.searchParams.get("animated") === "true");
}

interface MessageMenuProps {
    message?: Message;
    favoriteableId?: string | null;
    favoriteableType?: string | null;
    favoriteableName?: string | null;
    itemHref?: string;
    itemSrc?: string;
    mediaItem?: { url: string; proxyUrl?: string; contentType?: string; } | null;
}

const messagePatch: NavContextMenuPatchCallback = (children, props: MessageMenuProps) => {
    const { message, favoriteableId: id, favoriteableType, favoriteableName, itemHref, itemSrc, mediaItem } = props ?? {};
    if (!message) return;

    if (id && favoriteableType === "emoji") {
        const [, tag, written] = new RegExp(`<(a?):(\\w+?)(?:~\\d+)?:${id}>`).exec(message.content) ?? [];
        const reaction = message.reactions?.find(({ emoji }) => emoji.id === id)?.emoji;
        const name = written ?? reaction?.name ?? favoriteableName;
        if (name) children.push(emojiMenu(id, name, tag === "a" || !!reaction?.animated || isAnimated(itemHref ?? itemSrc)));
    } else if (id && favoriteableType === "sticker") {
        const sticker = message.stickerItems?.find(item => item.id === id);
        if (sticker) children.push(stickerMenu(sticker));
    } else if (mediaItem?.contentType?.startsWith("image/")) {
        children.push(copyMenu("xcord-image-emoji", "En faire un emoji sur", imageItem(mediaItem.url, mediaItem.proxyUrl)));
    }
};

const pickerPatch: NavContextMenuPatchCallback = (children, props: { target?: HTMLElement; }) => {
    const { id, name, type, formatType } = props?.target?.dataset ?? {};
    if (!id || !name) return;

    if (type === "emoji") children.push(emojiMenu(id, name, !!EmojiStore.getCustomEmojiById(id)?.animated));
    else if (type === "sticker") children.push(stickerMenu({ id, name, format_type: Number(formatType) }));
};

const soundPatch: NavContextMenuPatchCallback = (children, props: { sound?: SoundboardSound; }) => {
    const sound = props?.sound;
    // Discord's own sounds are already everywhere.
    if (!sound?.soundId || sound.guildId === "0") return;

    children.push(copyMenu("xcord-copy-sound", "Copier le son vers", soundItem(sound)));
};

export default definePlugin({
    name: "EmojiCopy",
    title: "Copier emojis, autocollants et sons",
    description: "Clic droit sur un emoji, un autocollant ou un son du soundboard pour l'ajouter à un autre serveur, ou sur une image pour en faire un emoji. Il faut avoir le droit d'en créer sur ce serveur.",
    category: "messages",
    enabledByDefault: true,

    start() {
        addContextMenuPatch("message", messagePatch);
        addContextMenuPatch("expression-picker", pickerPatch);
        addContextMenuPatch("sound-button-context", soundPatch);
    },

    stop() {
        removeContextMenuPatch("message", messagePatch);
        removeContextMenuPatch("expression-picker", pickerPatch);
        removeContextMenuPatch("sound-button-context", soundPatch);
    }
});
