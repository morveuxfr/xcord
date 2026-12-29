/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { markNewsRead, NEWS_PAGE, NewsImage, refreshNews, splitImages, useNews } from "@api/News";
import { Button } from "@components/Button";
import { Parser, useEffect, useState } from "@webpack/common";

import { Empty, Screen } from "./Screen";

function Picture({ url, alt, width }: NewsImage) {
    const [large, setLarge] = useState(false);
    const [failed, setFailed] = useState(false);
    if (failed) return null;

    return (
        <button
            type="button"
            className="xn-image"
            aria-label={`${large ? "Réduire" : "Agrandir"} : ${alt || "image"}`}
            aria-expanded={large}
            onClick={() => setLarge(!large)}
        >
            <img src={url} alt={alt} width={large ? undefined : width} onError={() => setFailed(true)} />
        </button>
    );
}

export default function NewsScreen({ onClose }: { onClose(): void; }) {
    const { items, read, status } = useNews();
    // What was unread when the page opened keeps its dot while it is open.
    const [readBefore] = useState(read);

    useEffect(() => void refreshNews(), []);
    useEffect(() => markNewsRead(), [items]);

    return (
        <Screen
            name="Annonces"
            subtitle="Les nouvelles de Vyx"
            tabs={[{ id: "all", label: "Toutes les annonces", count: items.length }]}
            tab="all"
            onTab={() => { }}
            onClose={onClose}
            actions={<>
                <Button size="small" variant="secondary" onClick={() => void VencordNative.native.openExternal(NEWS_PAGE)}>Voir sur GitHub</Button>
                <Button size="small" variant="secondary" onClick={() => void refreshNews()}>Actualiser</Button>
            </>}
        >
            <div className="xi-cards">
                {items.map(item => (
                    <article className={`xc-card xn-card${readBefore.includes(item.id) ? "" : " xi-unread"}`} key={item.id}>
                        <h3 className="xi-title">
                            {item.title}
                            {item.date && <time>{item.date}</time>}
                        </h3>
                        {splitImages(item.body).map((part, i) => typeof part === "string"
                            ? <div className="xn-body" key={i}>{Parser.parse(part, false, { allowLinks: true, allowHeading: true, allowList: true })}</div>
                            : <Picture {...part} key={i} />)}
                    </article>
                ))}
            </div>
            {!items.length && (status === "loading"
                ? <Empty title="Chargement…" />
                : status === "error"
                    ? <Empty title="Impossible de lire les annonces">Vérifie ta connexion, puis clique sur Actualiser.</Empty>
                    : <Empty title="Aucune annonce">Les nouvelles de Vyx s'afficheront ici.</Empty>)}
        </Screen>
    );
}
