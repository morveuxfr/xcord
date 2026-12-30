/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addContextMenuPatch, type NavContextMenuPatchCallback, removeContextMenuPatch } from "@api/ContextMenu";
import { Button } from "@components/Button";
import { ModalSize, openModal } from "@utils/modal";
import type { RenderModalProps, User } from "@vencord/discord-types";
import { Menu, React } from "@webpack/common";

import { definePlugin } from "./types";
import { Modal, ModalBody } from "./ui";

function avatarUrl(user: User, size: number) {
    if (!user.avatar) return `https://cdn.discordapp.com/embed/avatars/${(BigInt(user.id) >> 22n) % 6n}.png`;

    const extension = user.avatar.startsWith("a_") ? "gif" : "png";
    return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${extension}?size=${size}`;
}

function bannerUrl(user: User, size: number) {
    if (!user.banner) return null;

    const extension = user.banner.startsWith("a_") ? "gif" : "png";
    return `https://cdn.discordapp.com/banners/${user.id}/${user.banner}.${extension}?size=${size}`;
}

function MediaModal({ title, url, transitionState, onClose }: RenderModalProps & { title: string; url: string; }) {
    return (
        <Modal transitionState={transitionState} size={ModalSize.DYNAMIC} className="xcord-media-modal">
            <ModalBody>
                <img className="xcord-media-image" src={url} alt={title} />
                <div className="xcord-media-actions">
                    <Button variant="primary" size="small" onClick={() => VencordNative.native.openExternal(url)}>
                        Ouvrir en plein format
                    </Button>
                    <Button variant="secondary" size="small" onClick={onClose}>Fermer</Button>
                </div>
            </ModalBody>
        </Modal>
    );
}

function open(title: string, url: string) {
    openModal(props => <MediaModal {...props} title={title} url={url} />);
}

const patch: NavContextMenuPatchCallback = (children, props: { user?: User; }) => {
    const user = props?.user;
    if (!user) return;

    const banner = bannerUrl(user, 1024);

    children.push(
        <Menu.MenuGroup>
            <Menu.MenuItem
                id="xcord-view-avatar"
                label="Voir l'avatar"
                action={() => open(`Avatar de ${user.username}`, avatarUrl(user, 1024))}
            />
            {banner && (
                <Menu.MenuItem
                    id="xcord-view-banner"
                    label="Voir la bannière"
                    action={() => open(`Bannière de ${user.username}`, banner)}
                />
            )}
        </Menu.MenuGroup>
    );
};

export default definePlugin({
    name: "BiggerAvatars",
    title: "Avatars en grand",
    description: "Ouvre l'avatar et la bannière d'un membre en grand, depuis son menu contextuel.",
    category: "members",
    enabledByDefault: true,

    start() {
        addContextMenuPatch(["user-context", "user-profile-actions"], patch);
    },

    stop() {
        removeContextMenuPatch(["user-context", "user-profile-actions"], patch);
    }
});
