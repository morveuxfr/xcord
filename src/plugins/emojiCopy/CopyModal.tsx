/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Button } from "@components/Button";
import { Heading } from "@components/Heading";
import { ModalSize, openModal } from "@utils/modal";
import type { Guild, RenderModalProps } from "@vencord/discord-types";
import { React, showToast, useEffect, useRef, useState } from "@webpack/common";

import { Modal, ModalBody, ModalTitle } from "../ui";
import type { CopyItem } from "./copy";

const KINDS = {
    emoji: { title: "Ajouter l'emoji", max: 32 },
    sticker: { title: "Ajouter l'autocollant", max: 30 },
    sound: { title: "Ajouter le son", max: 32 }
};

/** Emoji names only take plain letters, digits and underscores. */
function cleanName(kind: CopyItem["kind"], name: string) {
    if (kind === "emoji") name = name.replace(/~\d+$/, "").normalize("NFD").replace(/\p{M}/gu, "").replace(/\W+/g, "_");
    return name.slice(0, KINDS[kind].max);
}

function CopyModal({ item, guild, transitionState, onClose }: RenderModalProps & { item: CopyItem; guild: Guild; }) {
    const { title, max } = KINDS[item.kind];
    const [name, setName] = useState(() => cleanName(item.kind, item.name));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [picture, setPicture] = useState(item.picture);
    const ready = useRef<ReturnType<CopyItem["prepare"]> | null>(null);
    const valid = name.trim().length >= 2;

    // The file gets ready while the name is being typed.
    const prepare = () => {
        const pending = item.prepare();
        pending.then(
            prepared => setPicture(shown => shown ?? prepared.picture),
            () => ready.current = null
        );
        return ready.current = pending;
    };
    useEffect(() => void prepare(), []);

    async function submit(event: React.FormEvent) {
        event.preventDefault();
        if (!valid || busy) return;
        setBusy(true);
        setError("");

        try {
            const { send } = await (ready.current ?? prepare());
            await send(guild.id, name.trim());
            showToast({ text: `${item.kind === "emoji" ? `:${name}:` : `« ${name.trim()} »`} ajouté à ${guild.name}`, variant: "success" });
            onClose();
        } catch (error: any) {
            // Discord says why in the user's language: no slot left, missing permission…
            setError(error?.body?.message || "Impossible de récupérer ce fichier.");
            setBusy(false);
        }
    }

    return (
        <Modal transitionState={transitionState} size={ModalSize.SMALL} className="xcord-compact">
            <ModalTitle><Heading>{title}</Heading></ModalTitle>
            <ModalBody>
                <form className="xc-form" onSubmit={submit}>
                    <div className="xcord-copy-row">
                        {(item.kind !== "sound" || item.emoji) && (
                            <div className="xcord-copy-preview">
                                {picture ? <img src={picture} alt="" /> : item.emoji}
                            </div>
                        )}
                        <label>
                            Nom sur {guild.name}
                            <input
                                className="xc-input"
                                value={name}
                                maxLength={max}
                                autoFocus
                                onFocus={event => event.currentTarget.select()}
                                onChange={event => setName(cleanName(item.kind, event.currentTarget.value))}
                            />
                        </label>
                    </div>
                    {error && <span className="xc-error" role="alert">{error}</span>}
                    <div className="xc-actions">
                        <Button type="submit" size="small" disabled={!valid || busy}>{busy ? "Ajout…" : "Ajouter"}</Button>
                        <Button type="button" size="small" variant="secondary" onClick={onClose}>Annuler</Button>
                    </div>
                </form>
            </ModalBody>
        </Modal>
    );
}

export function openCopyModal(item: CopyItem, guild: Guild) {
    openModal(props => <CopyModal {...props} item={item} guild={guild} />);
}
