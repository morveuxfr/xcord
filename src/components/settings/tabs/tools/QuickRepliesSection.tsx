/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { deleteQuickReply, MAX_REPLY_LENGTH, type QuickReply, saveQuickReply } from "@api/QuickReplies";
import { useSettings } from "@api/Settings";
import { Button } from "@components/Button";
import { Empty } from "@components/xcord/Screen";
import { Row, Rows, Section } from "@components/xcord/ui";
import { React, useState } from "@webpack/common";

function ReplyForm({ reply, onClose }: { reply?: QuickReply; onClose(): void; }) {
    const [title, setTitle] = useState(reply?.title ?? "");
    const [text, setText] = useState(reply?.text ?? "");
    const valid = Boolean(title.trim() && text.trim());

    return (
        <form
            className="xc-card xc-form"
            onSubmit={event => {
                event.preventDefault();
                if (!valid) return;
                saveQuickReply({ id: reply?.id ?? crypto.randomUUID(), title: title.trim(), text: text.trim() });
                onClose();
            }}
        >
            <input
                autoFocus
                className="xc-input"
                aria-label="Nom de la réponse"
                placeholder="Nom, par exemple « Bienvenue »"
                maxLength={60}
                value={title}
                onChange={event => setTitle(event.currentTarget.value)}
            />
            <textarea
                className="xc-input"
                aria-label="Texte de la réponse"
                placeholder="Le texte à insérer"
                maxLength={MAX_REPLY_LENGTH}
                value={text}
                onChange={event => setText(event.currentTarget.value)}
            />
            <div className="xc-actions">
                <Button type="submit" size="small" disabled={!valid}>Enregistrer</Button>
                <Button type="button" size="small" variant="secondary" onClick={onClose}>Annuler</Button>
            </div>
        </form>
    );
}

export function QuickRepliesSection() {
    const { xcordQuickReplies: replies } = useSettings(["xcordQuickReplies"]);
    const [editing, setEditing] = useState<string | null>(null);
    const close = () => setEditing(null);

    return (
        <Section
            title="Réponses prêtes"
            description="Tes textes fréquents. Le bouton Outils xCord, à côté de la zone de message, les insère sans les envoyer."
            actions={<Button size="small" onClick={() => setEditing("new")}>Ajouter</Button>}
        >
            {editing === "new" && <ReplyForm onClose={close} />}
            {replies.length > 0 && (
                <Rows>
                    {replies.map(reply => editing === reply.id
                        ? <ReplyForm key={reply.id} reply={reply} onClose={close} />
                        : (
                            <Row key={reply.id} title={reply.title} description={<span className="xc-clamp">{reply.text}</span>}>
                                <Button size="small" variant="secondary" onClick={() => setEditing(reply.id)}>Modifier</Button>
                                <Button
                                    size="small"
                                    variant="dangerSecondary"
                                    onClick={() => confirm(`Supprimer la réponse « ${reply.title} » ?`) && deleteQuickReply(reply.id)}
                                >
                                    Supprimer
                                </Button>
                            </Row>
                        ))}
                </Rows>
            )}
            {!replies.length && editing !== "new" && <Empty title="Aucune réponse">Ajoute un texte que tu écris souvent.</Empty>}
        </Section>
    );
}
