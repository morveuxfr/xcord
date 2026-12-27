/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { showNotice } from "@api/Notices";
import { checkXcordUpdate, getXcordUpdateState, installXcordUpdate, XCORD_UPDATE_EVENT, type XcordUpdateState } from "@api/XcordUpdater";
import { Button } from "@components/Button";
import { PencilIcon, PlusIcon, RestartIcon, SafetyIcon } from "@components/Icons";
import { Row, Rows, Section } from "@components/xcord/ui";
import { XCordMark } from "@components/XCordLogo";
import { isPhoenix } from "@utils/native";
import { React, useEffect, useState } from "@webpack/common";

import { type PatchNoteKind, XCORD_PATCH_NOTES } from "./changelog";

function PatchNoteIcon({ kind }: { kind: PatchNoteKind }) {
    const props = { width: 18, height: 18 };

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

export function shortVersion(version: string) {
    return version.replace(/^1\.15\.19-xCord-/, "").replace(/@.*$/, "") || version;
}

export function useXcordUpdateState(): XcordUpdateState {
    const [state, setState] = useState(getXcordUpdateState);

    useEffect(() => {
        const sync = () => setState(getXcordUpdateState());
        window.addEventListener(XCORD_UPDATE_EVENT, sync);
        void checkXcordUpdate();
        return () => window.removeEventListener(XCORD_UPDATE_EVENT, sync);
    }, []);

    return state;
}

export function updateLabel(state: XcordUpdateState) {
    if (state.installing) return "Installation…";
    if (state.restartPending) return "Redémarrer";
    if (state.checking && !state.status) return "Vérification…";
    if (state.status?.available) return `Installer ${shortVersion(state.status.remoteVersion)}`;
    return "Aucune mise à jour";
}

export function statusLabel(state: XcordUpdateState) {
    if (IS_WEB && !isPhoenix) return "xCord Web";
    if (state.restartPending) return "Mise à jour installée. Redémarre pour l'appliquer.";
    if (state.installing) return "Téléchargement…";
    if (state.checking) return "Vérification…";
    if (state.error) return "Vérification impossible";
    if (!state.status) return "Pas encore vérifié.";
    if (!state.status.supported) return "Cette installation ne gère pas les mises à jour automatiques.";
    if (state.status.available) return `Version ${shortVersion(state.status.remoteVersion)} disponible`;
    return "xCord est à jour";
}

export function UpdatePanel() {
    const state = useXcordUpdateState();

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
        <>
            <header className="xc-hero">
                <XCordMark width={56} height={56} />
                <div>
                    <h2>{statusLabel(state)}</h2>
                    <p>Version {shortVersion(XCORD_PATCH_NOTES.version)}{state.error && ` · ${state.error}`}</p>
                </div>
                <div className="xc-actions">
                    {(canUpdate || state.installing) && (
                        <Button size="small" onClick={() => void installXcordUpdate()} disabled={state.installing}>{updateLabel(state)}</Button>
                    )}
                    {(!IS_WEB || isPhoenix) && (
                        <Button size="small" variant="secondary" onClick={() => void checkXcordUpdate()} disabled={state.checking || state.installing}>Vérifier</Button>
                    )}
                </div>
            </header>

            <Section title="Nouveautés">
                <div className="xc-notes">
                    {XCORD_PATCH_NOTES.groups.map((group, i) => (
                        <details key={group.kind} open={i === 0}>
                            <summary className={`xcord-patch-group-${group.kind}`}>
                                <PatchNoteIcon kind={group.kind} />
                                {group.label}
                                <span>{group.notes.length}</span>
                            </summary>
                            <ul>
                                {group.notes.map(note => <li key={note.title}><strong>{note.title}</strong>{note.detail}</li>)}
                            </ul>
                        </details>
                    ))}
                </div>
            </Section>

            {!IS_WEB && (
                <Section title="Installation">
                    <Rows>
                        <Row title="Dossier de données" description="Tes réglages, tes thèmes et ta feuille de style">
                            <Button size="small" variant="secondary" onClick={() => VencordNative.settings.openFolder()}>Ouvrir</Button>
                        </Row>
                        <Row title="Réparer l'installation" description="En cas de problème après une mise à jour. Discord redémarre.">
                            <Button size="small" variant="secondary" onClick={() => void handleRepair()}>Réparer</Button>
                        </Row>
                    </Rows>
                </Section>
            )}
        </>
    );
}
