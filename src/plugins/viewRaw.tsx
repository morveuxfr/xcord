/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addMessagePopoverButton, removeMessagePopoverButton } from "@api/MessagePopover";
import { Button } from "@components/Button";
import { Heading } from "@components/Heading";
import { ModalSize, openModal } from "@utils/modal";
import type { Message, RenderModalProps } from "@vencord/discord-types";
import { React, showToast, useState } from "@webpack/common";

import { definePlugin } from "./types";
import { Modal, ModalBody, ModalTitle } from "./ui";

function RawIcon(props: any) {
    return (
        <svg width={20} height={20} viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
            <path d="m9.6 8.4-3.8 3.6 3.8 3.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <path d="m14.4 8.4 3.8 3.6-3.8 3.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
    );
}

function copy(label: string, value: string) {
    navigator.clipboard.writeText(value)
        .then(() => showToast({ text: `${label} copié`, variant: "success" }))
        .catch(() => showToast({ text: "Copie impossible", variant: "critical" }));
}

function RawModal({ message, transitionState, onClose }: RenderModalProps & { message: Message; }) {
    const [tab, setTab] = useState<"content" | "json">("content");

    const shown = tab === "content"
        ? message.content ?? ""
        : JSON.stringify(message, null, 2);

    return (
        <Modal transitionState={transitionState} size={ModalSize.LARGE} className="xcord-raw-modal">
            <ModalTitle>
                <Heading>Source du message</Heading>
            </ModalTitle>
            <ModalBody>
                <div className="xcord-raw-tabs">
                    <Button variant={tab === "content" ? "primary" : "secondary"} size="small" onClick={() => setTab("content")}>
                        Markdown
                    </Button>
                    <Button variant={tab === "json" ? "primary" : "secondary"} size="small" onClick={() => setTab("json")}>
                        JSON
                    </Button>
                    <Button variant="secondary" size="small" onClick={() => copy(tab === "content" ? "Markdown" : "JSON", shown)}>
                        Copier
                    </Button>
                    <Button variant="secondary" size="small" onClick={onClose}>Fermer</Button>
                </div>
                <pre className="xcord-raw-body">{shown || "(vide)"}</pre>
            </ModalBody>
        </Modal>
    );
}

export default definePlugin({
    name: "ViewRaw",
    title: "Message brut",
    description: "Affiche le markdown brut ou le JSON d'un message, avec un bouton pour le copier.",
    category: "messages",
    enabledByDefault: true,

    start() {
        addMessagePopoverButton("xcord-view-raw", message => ({
            key: "xcord-view-raw",
            label: "Voir la source",
            icon: RawIcon,
            onClick: () => openModal(props => (
                <RawModal {...props} message={message} />
            ))
        }), RawIcon);
    },

    stop() {
        removeMessagePopoverButton("xcord-view-raw");
    }
});
