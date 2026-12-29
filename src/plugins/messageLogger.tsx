/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./messageLogger.css";

import { addContextMenuPatch, type NavContextMenuPatchCallback, removeContextMenuPatch } from "@api/ContextMenu";
import { addMessageAccessory, removeMessageAccessory } from "@api/MessageAccessories";
import type { Message } from "@vencord/discord-types";
import { FluxDispatcher, Menu, MessageStore, Parser, React } from "@webpack/common";

import { pluginSettings } from "./index";
import { definePlugin } from "./types";
import { createSignal } from "./widgets/shared";

interface DeleteEvent {
    id: string;
    ids?: string[];
    channelId: string;
    mlDeleted?: boolean;
}

interface OldVersion {
    content: string;
    /** When this text was replaced. */
    replacedAt: Date;
}

const MAX_EDITED_MESSAGES = 300;
/** Some bots edit the same message forever. */
const MAX_VERSIONS = 10;

/** Old texts by message id, oldest first. Only in memory, like the deleted messages. */
const edits = createSignal<ReadonlyMap<string, OldVersion[]>>(new Map());

/** Runs before Discord's stores change: the old text is still there. */
function keepOldText(event: any) {
    if (event.type !== "MESSAGE_UPDATE") return;
    const { id, channel_id, content, edited_timestamp } = event.message ?? {};
    // Discord also sends this event when a link preview is added: the text is then the same.
    if (!edited_timestamp || typeof content !== "string") return;

    const old = MessageStore.getMessage(channel_id, id);
    if (!old?.content || old.content === content || !pluginSettings("MessageLogger").edits) return;

    const next = new Map(edits.get());
    const versions = [...next.get(id) ?? [], { content: old.content, replacedAt: new Date(edited_timestamp) }].slice(-MAX_VERSIONS);
    next.delete(id);
    next.set(id, versions);
    if (next.size > MAX_EDITED_MESSAGES) next.delete(next.keys().next().value!);
    edits.set(next);
}

function forgetEdits(id: string) {
    const next = new Map(edits.get());
    next.delete(id);
    edits.set(next);
}

function OldTexts({ message }: { message?: Message; }) {
    const versions = edits.use().get(message?.id ?? "");
    if (!versions) return null;

    return (
        <div className="xcord-old-texts">
            {versions.map(({ content, replacedAt }, i) => (
                <div key={i} className="xcord-old-text">
                    <span className="xcord-old-text-label" title={`Remplacé le ${replacedAt.toLocaleString("fr-FR")}`}>
                        Avant {replacedAt.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}
                    </span>
                    {Parser.parse(content, true, { channelId: message!.channel_id, messageId: message!.id })}
                </div>
            ))}
        </div>
    );
}

const clearMessagePatch: NavContextMenuPatchCallback = (children, { message }) => {
    if (message && !message.deleted && edits.get().has(message.id)) {
        children.push(
            <Menu.MenuGroup>
                <Menu.MenuItem id="xcord-clear-old-texts" label="Effacer l'ancien texte" color="danger" action={() => forgetEdits(message.id)} />
            </Menu.MenuGroup>
        );
    }

    if (!message?.deleted) return;

    children.push(
        <Menu.MenuGroup>
            <Menu.MenuItem
                id="xcord-clear-deleted-message"
                label="Effacer du journal Vyx"
                color="danger"
                action={() => FluxDispatcher.dispatch({
                    type: "MESSAGE_DELETE",
                    channelId: message.channel_id,
                    id: message.id,
                    mlDeleted: true
                })}
            />
        </Menu.MenuGroup>
    );
};

export default definePlugin({
    name: "MessageLogger",
    title: "Messages supprimés et modifiés",
    description: "Garde temporairement les messages supprimés déjà chargés, affichés en rouge, et l'ancien texte des messages modifiés.",
    category: "messages",
    restartNeeded: true,
    settings: {
        edits: { type: "boolean", label: "Garder l'ancien texte des messages modifiés", description: "Il s'affiche sous le message, jusqu'à la fermeture de Discord.", default: true }
    },

    handleDelete(cache: any, event: DeleteEvent, bulk: boolean) {
        if (!cache) return cache;

        const keepMessage = (id: string) => {
            const message = cache.get(id);
            if (!message) return;

            if (event.mlDeleted) {
                cache = cache.remove(id);
                return;
            }

            // Discord's ephemeral messages should still disappear when deleted.
            if ((message.flags & 64) === 64) {
                cache = cache.remove(id);
                return;
            }

            cache = cache.update(id, (current: any) => current.set("deleted", true));
        };

        if (bulk) {
            event.ids?.forEach(keepMessage);
        } else {
            keepMessage(event.id);
        }

        return cache;
    },

    start() {
        addContextMenuPatch(["message"], clearMessagePatch);
        FluxDispatcher.addInterceptor(keepOldText);
        addMessageAccessory("xcord-old-texts", props => <OldTexts message={props.message} />, 0);
    },

    stop() {
        removeContextMenuPatch(["message"], clearMessagePatch);
        removeMessageAccessory("xcord-old-texts");
        const index = FluxDispatcher._interceptors.indexOf(keepOldText);
        if (index !== -1) FluxDispatcher._interceptors.splice(index, 1);
        edits.set(new Map());
    },

    patches: [
        {
            find: '"MessageStore"',
            replacement: [
                {
                    match: /(?<=MESSAGE_DELETE:function\((\i)\)\{)(?=let.{0,100}(\i\.\i)\.getOrCreate)/,
                    replace: `
                        let cache = $2.getOrCreate($1.channelId);
                        cache = $self.handleDelete(cache, $1, false);
                        $2.commit(cache);
                        return;
                    `
                },
                {
                    match: /(?<=MESSAGE_DELETE_BULK:function\((\i)\)\{)(?=let.{0,100}(\i\.\i)\.getOrCreate)/,
                    replace: `
                        let cache = $2.getOrCreate($1.channelId);
                        cache = $self.handleDelete(cache, $1, true);
                        $2.commit(cache);
                        return;
                    `
                }
            ]
        },
        {
            find: "}addReaction(",
            replacement: {
                match: /this\.customRenderedContent=(\i)\.customRenderedContent,/,
                replace: "$&this.deleted = $1.deleted || false;"
            }
        },
        {
            find: ".PREMIUM_REFERRAL&&(",
            replacement: {
                match: /(?<=null!=\i\.edited_timestamp\)return )\i\((\i),\{reactions:(\i)\.reactions.{0,50}\}\)/,
                replace: "Object.assign($&,{ deleted:$1.deleted })"
            }
        },
        {
            find: "Message must not be a thread starter message",
            replacement: {
                match: /\)\("li",\{(.+?),className:/,
                replace: ')("li",{$1,className:(arguments[0].message.deleted ? "xcord-message-deleted " : "")+'
            }
        }
    ]
});
