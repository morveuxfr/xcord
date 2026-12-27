/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addAccountCard, type CardState, removeAccountCard } from "@api/AccountPanel";
import { get, set } from "@api/DataStore";
import { Logger } from "@utils/Logger";

import { definePlugin } from "../types";
import { createSignal, Icons } from "./shared";

const NAME = "NotesCard";
const KEY = "xcord-notepad";
const logger = new Logger("xCord:Notes", "#5865f2");

/** null until the saved text is there, so typing early cannot erase it. */
const text = createSignal<string | null>(null);
let saving: ReturnType<typeof setTimeout> | undefined;

function save() {
    clearTimeout(saving);
    saving = undefined;
    const value = text.get();
    if (value != null) void set(KEY, value).catch(error => logger.error("Impossible d'enregistrer les notes", error));
}

const flush = () => { if (saving) save(); };

const useCardState = (): CardState => "ready";

function Card() {
    const value = text.use();
    return (
        <section className="xcord-w" aria-label="Bloc-notes">
            <textarea
                className="xcord-w-input xcord-notes"
                rows={3}
                value={value ?? ""}
                disabled={value == null}
                placeholder="Tes notes, enregistrées toutes seules"
                aria-label="Bloc-notes"
                onChange={event => {
                    text.set(event.currentTarget.value);
                    clearTimeout(saving);
                    saving = setTimeout(save, 400);
                }}
                onBlur={flush}
            />
        </section>
    );
}

export default definePlugin({
    name: NAME,
    title: "Bloc-notes",
    description: "Trois lignes à portée de main au-dessus de ton profil, enregistrées toutes seules sur ce PC.",
    category: "widgets",
    enabledByDefault: true,

    start() {
        void get<string>(KEY)
            .then(stored => text.set(typeof stored === "string" ? stored : ""))
            .catch(error => logger.error("Impossible de charger les notes", error));
        window.addEventListener("beforeunload", flush);
        addAccountCard({ id: NAME, title: "Bloc-notes", icon: Icons.notes, order: 90, useCardState, Card });
    },

    stop() {
        flush();
        window.removeEventListener("beforeunload", flush);
        removeAccountCard(NAME);
    }
});
