/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./messageLogger.css";

import { addContextMenuPatch, type NavContextMenuPatchCallback, removeContextMenuPatch } from "@api/ContextMenu";
import { FluxDispatcher, Menu, React } from "@webpack/common";

import { definePlugin } from "./types";

interface DeleteEvent {
    id: string;
    ids?: string[];
    channelId: string;
    mlDeleted?: boolean;
}

const clearMessagePatch: NavContextMenuPatchCallback = (children, { message }) => {
    if (!message?.deleted) return;

    children.push(
        <Menu.MenuGroup>
            <Menu.MenuItem
                id="xcord-clear-deleted-message"
                label="Effacer du journal xCord"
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
    title: "Messages supprimés",
    description: "Garde temporairement les messages supprimés déjà chargés et les affiche en rouge dans le salon.",
    category: "messages",
    restartNeeded: true,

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
    },

    stop() {
        removeContextMenuPatch(["message"], clearMessagePatch);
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
