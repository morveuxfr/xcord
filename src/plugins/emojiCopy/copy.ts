/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Sticker, StickerItem } from "@vencord/discord-types";
import type { SoundboardSound } from "@vencord/discord-types/src/stores/SoundboardStore";
import { Constants, RestAPI, StickersStore } from "@webpack/common";

export interface Prepared {
    /** Adds the file to a server, under the chosen name. */
    send(guildId: string, name: string): Promise<unknown>;
    /** What the file looks like once ready, when it is not known before. */
    picture?: string;
}

export interface CopyItem {
    kind: "emoji" | "sticker" | "sound";
    name: string;
    /** Address of the picture shown in the window; without it, the prepared file is shown. */
    picture?: string;
    /** Emoji shown when there is no picture. */
    emoji?: string | null;
    /** Downloads and shrinks the file, so that only the upload is left when the name is confirmed. */
    prepare(): Promise<Prepared>;
}

/** Discord refuses anything heavier. */
const MAX_EMOJI_BYTES = 256 * 1024;
const MAX_FILE_BYTES = 512 * 1024;
const EMOJI_SIZE = 128;

const STICKER_TYPE_GUILD = 2;
const STICKER_FORMAT_LOTTIE = 3;
const STICKER_FORMAT_GIF = 4;

const CDN = "https://cdn.discordapp.com";
const MEDIA = "https://media.discordapp.net";

/** The first of these addresses that answers with a file light enough. */
async function download(urls: string[], maxBytes = Infinity) {
    for (const url of urls) {
        const res = await fetch(url).catch(() => null);
        if (!res?.ok) continue;
        const blob = await res.blob();
        if (blob.size <= maxBytes) return blob;
    }

    throw new Error("No usable file");
}

const toDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
});

async function preparedEmoji(blob: Blob): Promise<Prepared> {
    const image = await toDataUrl(blob);
    return {
        picture: image,
        send: (guildId, name) => RestAPI.post({ url: Constants.Endpoints.GUILD_EMOJIS(guildId), body: { name, image } })
    };
}

export function emojiItem(id: string, name: string, animated: boolean): CopyItem {
    const url = `${CDN}/emojis/${id}.${animated ? "gif" : "png"}`;

    return {
        kind: "emoji",
        name,
        picture: `${url}?size=96`,
        // The original first, then smaller and smaller.
        prepare: async () => preparedEmoji(await download(["", "?size=128", "?size=96", "?size=64"].map(size => url + size), MAX_EMOJI_BYTES))
    };
}

export const isLottie = (sticker: Pick<StickerItem, "format_type">) => Number(sticker.format_type) === STICKER_FORMAT_LOTTIE;

/** Only stickers made by a server can be copied, not Discord's own. */
export const isDiscordSticker = (sticker?: Sticker) => !!sticker && Number(sticker.type) !== STICKER_TYPE_GUILD;

export function stickerItem({ id, name, format_type }: StickerItem): CopyItem {
    const gif = Number(format_type) === STICKER_FORMAT_GIF;
    const file = `${id}.${gif ? "gif" : "png"}`;

    return {
        kind: "sticker",
        name,
        picture: `${MEDIA}/stickers/${file}?size=160`,
        async prepare() {
            const [sticker, blob] = await Promise.all([
                StickersStore.getStickerById(id) ?? RestAPI.get({ url: Constants.Endpoints.STICKER(id) }).then(res => res.body as Sticker),
                // GIF stickers only exist on the media server.
                download([...gif ? [] : [`${CDN}/stickers/${file}`], `${MEDIA}/stickers/${file}?size=320`], MAX_FILE_BYTES)
            ]);
            if (isDiscordSticker(sticker)) throw new Error("Not a server sticker");

            return {
                send(guildId, newName) {
                    const body = new FormData();
                    body.append("name", newName);
                    body.append("tags", sticker.tags || "⭐");
                    body.append("description", sticker.description ?? "");
                    body.append("file", blob, file);
                    return RestAPI.post({ url: Constants.Endpoints.GUILD_STICKER_PACKS(guildId), body });
                }
            };
        }
    };
}

export function soundItem({ soundId, name, volume, emojiId, emojiName }: SoundboardSound): CopyItem {
    // A server's own emoji does not follow the sound to another server.
    const emoji = emojiId ? null : emojiName;

    return {
        kind: "sound",
        name,
        emoji,
        async prepare() {
            const sound = await toDataUrl(await download([`${CDN}/soundboard-sounds/${soundId}`], MAX_FILE_BYTES));
            return {
                send: (guildId, newName) => RestAPI.post({
                    url: Constants.Endpoints.GUILD_SOUNDBOARD_SOUNDS(guildId),
                    body: { name: newName, sound, volume, emoji_id: null, emoji_name: emoji ?? null }
                })
            };
        }
    };
}

/** Decoded off the main thread, then redrawn at the size of an emoji. */
async function shrink(blob: Blob) {
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, EMOJI_SIZE / Math.max(bitmap.width, bitmap.height));
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
    const context = canvas.getContext("2d")!;
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas.convertToBlob({ type: "image/png" });
}

function fileName(url: string) {
    try {
        return decodeURIComponent(new URL(url).pathname.split("/").pop()!).replace(/\.\w+$/, "");
    } catch {
        return "";
    }
}

export function imageItem(url: string, proxyUrl?: string): CopyItem {
    const urls = proxyUrl && proxyUrl !== url ? [url, proxyUrl] : [url];

    return {
        kind: "emoji",
        name: fileName(url),
        async prepare() {
            const blob = await download(urls);
            // A light GIF is sent as it is, to stay animated.
            const keep = blob.type === "image/gif" && blob.size <= MAX_EMOJI_BYTES;
            return preparedEmoji(keep ? blob : await shrink(blob));
        }
    };
}
