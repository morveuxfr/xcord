/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addContextMenuPatch, type NavContextMenuPatchCallback, removeContextMenuPatch } from "@api/ContextMenu";
import { addReminder, formatWhen, HOUR, MINUTE, startReminders, stopReminders, tomorrowMorning } from "@api/Reminders";
import { Button } from "@components/Button";
import { Heading } from "@components/Heading";
import { ClockIcon } from "@components/Icons";
import { ModalSize, openModal } from "@utils/modal";
import type { Message, RenderModalProps } from "@vencord/discord-types";
import { Menu, moment, React, showToast, useState } from "@webpack/common";

import { definePlugin } from "./types";
import { Modal, ModalBody, ModalTitle } from "./ui";

async function remind(message: Message, at: number) {
    try {
        await addReminder(message, at);
        showToast({ text: `Rappel prévu ${formatWhen(at)}`, variant: "success" });
    } catch {
        showToast({ text: "Impossible d'enregistrer le rappel", variant: "critical" });
    }
}

const inputValue = (at: number) => moment(at).format("YYYY-MM-DDTHH:mm");

function TimeModal({ onPick, transitionState, onClose }: RenderModalProps & { onPick(at: number): void; }) {
    const [value, setValue] = useState(() => inputValue(Date.now() + HOUR));
    const at = new Date(value).getTime();
    const valid = at > Date.now();

    return (
        <Modal transitionState={transitionState} size={ModalSize.SMALL} className="xcord-compact">
            <ModalTitle><Heading>Me le rappeler</Heading></ModalTitle>
            <ModalBody>
                <form
                    className="xc-form"
                    onSubmit={event => {
                        event.preventDefault();
                        if (!valid) return;
                        onPick(at);
                        onClose();
                    }}
                >
                    <input
                        type="datetime-local"
                        className="xc-input"
                        aria-label="Date et heure du rappel"
                        value={value}
                        min={inputValue(Date.now())}
                        onChange={event => setValue(event.currentTarget.value)}
                    />
                    {!valid && <span className="xc-error">Choisis une heure à venir.</span>}
                    <div className="xc-actions">
                        <Button type="submit" size="small" disabled={!valid}>Enregistrer</Button>
                        <Button type="button" size="small" variant="secondary" onClick={onClose}>Annuler</Button>
                    </div>
                </form>
            </ModalBody>
        </Modal>
    );
}

export function openTimePicker(onPick: (at: number) => void) {
    openModal(props => <TimeModal {...props} onPick={onPick} />);
}

const menuPatch: NavContextMenuPatchCallback = (children, { message }: { message?: Message; }) => {
    if (!message?.id) return;

    children.push(
        <Menu.MenuGroup>
            <Menu.MenuItem id="xcord-remind" label="Me le rappeler" icon={ClockIcon}>
                <Menu.MenuItem id="xcord-remind-20m" label="Dans 20 minutes" action={() => void remind(message, Date.now() + 20 * MINUTE)} />
                <Menu.MenuItem id="xcord-remind-1h" label="Dans 1 heure" action={() => void remind(message, Date.now() + HOUR)} />
                <Menu.MenuItem id="xcord-remind-3h" label="Dans 3 heures" action={() => void remind(message, Date.now() + 3 * HOUR)} />
                <Menu.MenuItem id="xcord-remind-tomorrow" label="Demain à 9 h" action={() => void remind(message, tomorrowMorning())} />
                <Menu.MenuItem id="xcord-remind-custom" label="Choisir l'heure…" action={() => openTimePicker(at => void remind(message, at))} />
            </Menu.MenuItem>
        </Menu.MenuGroup>
    );
};

export default definePlugin({
    name: "Reminders",
    title: "Rappels",
    description: "Clic droit sur un message, puis « Me le rappeler » : il revient dans l'Inbox à l'heure choisie, si Discord est ouvert.",
    category: "messages",
    enabledByDefault: true,

    start() {
        startReminders();
        addContextMenuPatch("message", menuPatch);
    },

    stop() {
        stopReminders();
        removeContextMenuPatch("message", menuPatch);
    }
});
