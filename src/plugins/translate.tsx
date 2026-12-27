/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./translate.css";

import { addContextMenuPatch, type NavContextMenuPatchCallback, removeContextMenuPatch } from "@api/ContextMenu";
import { addMessageAccessory, removeMessageAccessory } from "@api/MessageAccessories";
import { addMessagePopoverButton, removeMessagePopoverButton } from "@api/MessagePopover";
import type { Message } from "@vencord/discord-types";
import { Menu, React, showToast, useEffect, useState } from "@webpack/common";

import { pluginSettings } from "./index";
import { definePlugin } from "./types";

// Adapted from Vencord's Translate plugin (Ven, AshtonMemer, koish1).
const setters = new Map<string, (text: string | null) => void>();

// MyMemory refuses more than 500 bytes per request.
const MAX_BYTES = 480;

function split(text: string) {
    const encoder = new TextEncoder();
    const parts: string[] = [];
    let current = "";

    for (const char of text) {
        if (encoder.encode(current + char).length > MAX_BYTES) {
            const space = current.lastIndexOf(" ");
            const end = space > 0 ? space : current.length;
            parts.push(current.slice(0, end));
            current = current.slice(end);
        }
        current += char;
    }

    return [...parts, current].filter(part => part.trim());
}

function decodeEntities(text: string) {
    const area = document.createElement("textarea");
    area.innerHTML = text;
    return area.value;
}

async function translate(text: string, target: string) {
    const translated: string[] = [];

    for (const part of split(text)) {
        const res = await fetch("https://api.mymemory.translated.net/get?" + new URLSearchParams({
            q: part,
            langpair: `autodetect|${target}`
        }));
        const data = await res.json();

        if (String(data.responseDetails).includes("DISTINCT LANGUAGES")) translated.push(part);
        else if (res.status === 429 || data.quotaFinished) throw new Error("Limite de traductions atteinte pour aujourd'hui");
        else if (Number(data.responseStatus) !== 200) throw new Error("Traduction impossible");
        else translated.push(decodeEntities(data.responseData.translatedText));
    }

    return translated.join(" ");
}

// Mentions and custom emoji are Discord markup: useless to a translator, and they carry IDs.
function getText(message: Message) {
    const content = message?.content || message?.messageSnapshots?.[0]?.message.content || "";
    return content.replace(/<(?:a?:\w+:\d+|[@#][!&]?\d+)>/g, "").trim();
}

async function run(message: Message) {
    try {
        const text = getText(message);
        const result = await translate(text, pluginSettings("Translate").target);
        if (result.trim() === text) showToast({ text: "Ce message est déjà dans ta langue", variant: "default" });
        else setters.get(message.id)?.(result);
    } catch (error) {
        showToast({ text: error instanceof Error ? error.message : "Traduction impossible", variant: "critical" });
    }
}

function TranslateIcon(props: any) {
    return (
        <svg width={20} height={20} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
            <path d="m12.9 15.1-2.6-2.5a17.5 17.5 0 0 0 3.8-6.6H17V4h-7V2H8v2H1v2h11.2a15.7 15.7 0 0 1-3.2 5.4A15.6 15.6 0 0 1 6.7 8h-2a17.6 17.6 0 0 0 3 4.6l-5.1 5L4 19l5-5 3.1 3.1.8-2ZM18.5 10h-2L12 22h2l1.1-3h4.8l1.1 3h2l-4.5-12Zm-2.6 7 1.6-4.3 1.6 4.3h-3.2Z" />
        </svg>
    );
}

function Translation({ message }: { message: Message; }) {
    const [text, setText] = useState<string | null>(null);

    useEffect(() => {
        setters.set(message.id, setText);
        return () => {
            if (setters.get(message.id) === setText) setters.delete(message.id);
        };
    }, [message.id]);

    if (!text) return null;

    return (
        <div className="xcord-translation">
            <span>{text}</span>
            <button type="button" onClick={() => setText(null)}>Masquer la traduction</button>
        </div>
    );
}

const menuPatch: NavContextMenuPatchCallback = (children, { message }: { message: Message; }) => {
    if (!getText(message)) return;

    children.push(
        <Menu.MenuGroup>
            <Menu.MenuItem id="xcord-translate" label="Traduire" icon={TranslateIcon} action={() => void run(message)} />
        </Menu.MenuGroup>
    );
};

export default definePlugin({
    name: "Translate",
    title: "Traduction",
    description: "Traduit un message : le texte du message est envoyé à MyMemory seulement quand tu cliques sur Traduire.",
    category: "messages",
    enabledByDefault: true,
    settings: {
        target: {
            type: "select",
            label: "Traduire vers",
            default: "fr",
            options: [
                { label: "Français", value: "fr" },
                { label: "Anglais", value: "en" },
                { label: "Espagnol", value: "es" },
                { label: "Allemand", value: "de" },
                { label: "Italien", value: "it" },
                { label: "Portugais", value: "pt" },
                { label: "Arabe", value: "ar" }
            ]
        }
    },

    start() {
        addMessageAccessory("xcord-translate", props => props.message ? <Translation message={props.message} /> : null);
        addMessagePopoverButton("xcord-translate", message => getText(message)
            ? { key: "xcord-translate", label: "Traduire", icon: TranslateIcon, onClick: () => void run(message) }
            : null, TranslateIcon);
        addContextMenuPatch("message", menuPatch);
    },

    stop() {
        removeMessageAccessory("xcord-translate");
        removeMessagePopoverButton("xcord-translate");
        removeContextMenuPatch("message", menuPatch);
    }
});
