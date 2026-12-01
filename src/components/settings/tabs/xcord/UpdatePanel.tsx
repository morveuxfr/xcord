/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { showNotice } from "@api/Notices";
import { checkXcordUpdate, getXcordUpdateState, installXcordUpdate, XCORD_UPDATE_EVENT, type XcordUpdateState } from "@api/XcordUpdater";
import { Button } from "@components/Button";
import { Card } from "@components/Card";
import { Heading } from "@components/Heading";
import { FolderIcon, PencilIcon, PlusIcon, RestartIcon, SafetyIcon } from "@components/Icons";
import { Paragraph } from "@components/Paragraph";
import { XCordMark } from "@components/XCordLogo";
import { React, useEffect, useState } from "@webpack/common";

import gitHash from "~git-hash";

import { type PatchNoteKind, XCORD_PATCH_NOTES } from "./changelog";

function PatchNoteIcon({ kind }: { kind: PatchNoteKind }) {
    const props = { width: 16, height: 16, className: "xcord-patch-svg" };

    switch (kind) {
        case "added":
            return <PlusIcon {...props} />;
        case "changed":
            return <PencilIcon {...props} />;
        case "fixed":
            return <RestartIcon {...props} />;
        case "security":
            return <SafetyIcon {...props} />;
    }
}

function shortVersion(version: string) {
    return version.replace(/^1\.15\.19-xCord-/, "").replace(/@.*$/, "") || version;
}

function useXcordUpdateState(): XcordUpdateState {
    const [state, setState] = useState(getXcordUpdateState);

    useEffect(() => {
        const sync = () => setState(getXcordUpdateState());
        window.addEventListener(XCORD_UPDATE_EVENT, sync);
        void checkXcordUpdate();
        return () => window.removeEventListener(XCORD_UPDATE_EVENT, sync);
    }, []);

    return state;
}

function updateLabel(state: XcordUpdateState) {
    if (state.installing) return "Installation...";
    if (state.restartPending) return "Redémarrer Discord";
    if (state.checking && !state.status) return "Vérification...";
    if (state.status?.available) return `Installer ${shortVersion(state.status.remoteVersion)}`;
    return "Aucune mise à jour";
}

function statusLabel(state: XcordUpdateState) {
    if (state.restartPending) return "Mise à jour installée, en attente de redémarrage.";
    if (state.installing) return "Téléchargement des fichiers xCord...";
    if (state.checking) return "Vérification des mises à jour...";
    if (state.error) return state.error;
    if (!state.status) return "Statut inconnu.";
    if (!state.status.supported) return "Cette installation ne gère pas les mises à jour automatiques.";
    if (state.status.available) return `Version ${shortVersion(state.status.remoteVersion)} disponible.`;
    return "xCord est à jour.";
}

export function UpdatePanel() {
    const state = useXcordUpdateState();

    const totalNotes = XCORD_PATCH_NOTES.groups.reduce((total, group) => total + group.notes.length, 0);
    const canUpdate = Boolean(state.status?.available) || state.restartPending;

    async function handleRepair() {
        if (!confirm("Réparer l'installation avec l'installateur local ? Discord va redémarrer.")) return;

        try {
            const started = await VencordNative.native.runInstaller();
            showNotice({ message: started ? "Réparation xCord lancée." : "Installateur xCord introuvable." });
        } catch (error) {
            showNotice({ message: `Réparation impossible : ${String(error)}` });
        }
    }

    return (
        <div className="xcord-release">
            <Card className="xcord-release-hero" defaultPadding={false}>
                <div className="xcord-release-glow" aria-hidden="true" />
                <div className="xcord-release-hero-main">
                    <XCordMark width={56} height={56} />
                    <div className="xcord-release-hero-copy">
                        <div className="xcord-release-kicker">Release {XCORD_PATCH_NOTES.version}</div>
                        <Heading>Centre de mise à jour xCord</Heading>
                        <Paragraph>{XCORD_PATCH_NOTES.summary}</Paragraph>
                    </div>
                </div>
                <div className="xcord-release-hero-actions">
                    <Button
                        variant="primary"
                        onClick={() => void installXcordUpdate()}
                        disabled={state.installing || !canUpdate}
                    >
                        {updateLabel(state)}
                    </Button>
                    <Button
                        variant="secondary"
                        onClick={() => void checkXcordUpdate()}
                        disabled={state.checking || state.installing}
                    >
                        <RestartIcon width={16} height={16} />
                        Vérifier
                    </Button>
                    <Button variant="secondary" onClick={() => VencordNative.settings.openFolder()}>
                        <FolderIcon width={16} height={16} />
                        Ouvrir les données
                    </Button>
                </div>
                <Paragraph className="xcord-release-status">{statusLabel(state)}</Paragraph>
            </Card>

            <div className="xcord-release-stats">
                <div className="xcord-release-stat">
                    <strong>{XCORD_PATCH_NOTES.groups.length}</strong>
                    <span>catégories</span>
                </div>
                <div className="xcord-release-stat">
                    <strong>{totalNotes}</strong>
                    <span>notes</span>
                </div>
                <div className="xcord-release-stat">
                    <strong>{gitHash}</strong>
                    <span>build actuel</span>
                </div>
            </div>

            <Heading className="xcord-release-heading">Patch notes</Heading>
            <Card className="xcord-patch-card" defaultPadding={false}>
                <div className="xcord-patch-head">
                    <div className="xcord-patch-version">{XCORD_PATCH_NOTES.version}</div>
                    <div className="xcord-patch-head-copy">
                        <Heading>{XCORD_PATCH_NOTES.title}</Heading>
                        <Paragraph>Build installée sur ce client.</Paragraph>
                    </div>
                    <span className="xcord-patch-latest">Latest</span>
                </div>

                <div className="xcord-patch-groups">
                    {XCORD_PATCH_NOTES.groups.map(group => (
                        <section className="xcord-patch-group" key={group.kind}>
                            <div className={`xcord-patch-group-title xcord-patch-group-${group.kind}`}>
                                <span className="xcord-patch-icon">
                                    <PatchNoteIcon kind={group.kind} />
                                </span>
                                <strong>{group.label}</strong>
                                <span className="xcord-patch-count">{group.notes.length}</span>
                            </div>
                            <ul className="xcord-patch-list">
                                {group.notes.map(note => (
                                    <li className="xcord-patch-note" key={note.title}>
                                        <strong>{note.title}</strong>
                                        <span>{note.detail}</span>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    ))}
                </div>
            </Card>

            <div className="xcord-release-footer">
                <RestartIcon width={14} height={14} />
                Les mises à jour remplacent seulement les fichiers xCord : pas de réinstallation.
                <Button variant="secondary" size="xs" onClick={() => void handleRepair()}>Réparer l'installation</Button>
            </div>
        </div>
    );
}
