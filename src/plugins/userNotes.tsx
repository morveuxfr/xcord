/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addContextMenuPatch, type NavContextMenuPatchCallback, removeContextMenuPatch } from "@api/ContextMenu";
import { get, set } from "@api/DataStore";
import { addMemberListDecorator, removeMemberListDecorator } from "@api/MemberListDecorators";
import { Button } from "@components/Button";
import { Heading } from "@components/Heading";
import { ModalSize, openModal } from "@utils/modal";
import type { RenderModalProps, User } from "@vencord/discord-types";
import { Menu, React, Tooltip, useState } from "@webpack/common";

import { definePlugin } from "./types";
import { Modal, ModalBody, ModalTitle } from "./ui";

const NOTES_KEY = "xcord-user-notes";
const NOTES_EVENT = "xcord-user-notes-update";
const MAX_LENGTH = 500;

let notes: Record<string, string> = {};

export const getUserNote = (userId: string): string | undefined => notes[userId];

function notify() {
    window.dispatchEvent(new Event(NOTES_EVENT));
}

async function save() {
    await set(NOTES_KEY, notes).catch(() => undefined);
    notify();
}

function NoteIcon() {
    return (
        <svg width={10} height={10} viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M6 3.5h8.5L19 8v12.5H6z" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
            <path d="M9 11h6M9 15h4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
    );
}

function NoteBadge({ userId }: { userId: string; }) {
    const [, setTick] = useState(0);

    React.useEffect(() => {
        const refresh = () => setTick(tick => tick + 1);
        window.addEventListener(NOTES_EVENT, refresh);
        return () => window.removeEventListener(NOTES_EVENT, refresh);
    }, []);

    const note = notes[userId];
    if (!note) return null;

    return (
        <Tooltip text={note}>
            {tooltipProps => (
                <span {...tooltipProps} className="xcord-user-note" aria-label={note}>
                    <NoteIcon />
                </span>
            )}
        </Tooltip>
    );
}

function NoteModal({ user, transitionState, onClose }: RenderModalProps & { user: User; }) {
    const [value, setValue] = useState(notes[user.id] ?? "");

    return (
        <Modal transitionState={transitionState} size={ModalSize.SMALL} className="xcord-note-modal">
            <ModalTitle>
                <Heading>Note sur {user.username}</Heading>
            </ModalTitle>
            <ModalBody>
                <textarea
                    className="xcord-note-input"
                    value={value}
                    maxLength={MAX_LENGTH}
                    rows={5}
                    placeholder="Visible seulement par toi, stockée en local."
                    onChange={event => setValue(event.target.value.slice(0, MAX_LENGTH))}
                />
                <div className="xcord-note-actions">
                    <Button
                        variant="primary"
                        size="small"
                        onClick={() => {
                            const trimmed = value.trim();
                            if (trimmed) notes[user.id] = trimmed;
                            else delete notes[user.id];

                            void save();
                            onClose();
                        }}
                    >
                        Enregistrer
                    </Button>
                    <Button variant="secondary" size="small" onClick={onClose}>Annuler</Button>
                </div>
            </ModalBody>
        </Modal>
    );
}

const patch: NavContextMenuPatchCallback = (children, props: { user?: User; }) => {
    const user = props?.user;
    if (!user) return;

    children.push(
        <Menu.MenuGroup>
            <Menu.MenuItem
                id="xcord-user-note"
                label={notes[user.id] ? "Modifier ma note" : "Ajouter une note"}
                action={() => openModal(modalProps => <NoteModal {...modalProps} user={user} />)}
            />
        </Menu.MenuGroup>
    );
};

export default definePlugin({
    name: "UserNotes",
    title: "Notes sur les membres",
    description: "Une note libre par personne, visible seulement par toi, avec un repère dans la liste des membres.",
    category: "members",

    start() {
        void get<Record<string, string>>(NOTES_KEY)
            .then(stored => { notes = stored && typeof stored === "object" ? stored : {}; notify(); })
            .catch(() => undefined);

        addContextMenuPatch(["user-context", "user-profile-actions"], patch);
        addMemberListDecorator("xcord-user-note", ({ user }) => user ? <NoteBadge userId={user.id} /> : null);
    },

    stop() {
        removeContextMenuPatch(["user-context", "user-profile-actions"], patch);
        removeMemberListDecorator("xcord-user-note");
    }
});
