/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Button } from "@components/Button";
import { Heading } from "@components/Heading";
import { openModal } from "@utils/modal";
import type { RenderModalProps } from "@vencord/discord-types";
import { React, useState } from "@webpack/common";

import { Modal, ModalBody, ModalTitle } from "../ui";
import { type Category, saveCategory } from "./data";

function CategoryModal({ category, isNew, transitionState, onClose }: RenderModalProps & { category: Category; isNew: boolean; }) {
    const [name, setName] = useState(category.name);
    const [color, setColor] = useState(category.color);

    return (
        <Modal transitionState={transitionState}>
            <ModalTitle>
                <Heading>{isNew ? "Nouvelle catégorie" : "Modifier la catégorie"}</Heading>
            </ModalTitle>
            <ModalBody>
                <form
                    className="xcord-pindms-form"
                    onSubmit={event => {
                        event.preventDefault();
                        if (!name.trim()) return;
                        saveCategory({ ...category, name: name.trim(), color });
                        onClose();
                    }}
                >
                    <label>
                        Nom
                        <input type="text" className="xcord-pl-input" value={name} maxLength={50} autoFocus onChange={e => setName(e.target.value)} />
                    </label>
                    <label>
                        Couleur
                        <input type="color" value={color} onChange={e => setColor(e.target.value)} />
                    </label>
                    <Button type="submit" disabled={!name.trim()}>Enregistrer</Button>
                </form>
            </ModalBody>
        </Modal>
    );
}

export function openCategoryModal(category: Category, isNew = false) {
    openModal(props => <CategoryModal {...props} category={category} isNew={isNew} />);
}
