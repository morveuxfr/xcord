/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Settings, useSettings } from "@api/Settings";
import ErrorBoundary from "@components/ErrorBoundary";
import { useEffect, useState } from "@webpack/common";
import type { ComponentType } from "react";

const MAX_OPEN = 2;
const CHANGE_EVENT = "xcord-cards-change";

/** "show": has something to say now. "ready": can be opened from the menu. null: nothing to show. */
export type CardState = "show" | "ready" | null;

export interface AccountCard {
    id: string;
    title: string;
    /** SVG path on a 24x24 grid, for the menu. */
    icon: string;
    /** Position in the stack, and priority when there is not enough room. */
    order: number;
    /** Appears by itself when it has something to say. The others wait to be opened from the menu. */
    auto?: boolean;
    useCardState(): CardState;
    Card: ComponentType;
}

const cards = new Map<string, AccountCard>();
/** Closed by hand. Comes back once the card has nothing left to say, then has something new. */
const closed = new Set<string>();

const notify = () => window.dispatchEvent(new Event(CHANGE_EVENT));

export function addAccountCard(card: AccountCard) {
    cards.set(card.id, card);
    notify();
}

export function removeAccountCard(id: string) {
    cards.delete(id);
    notify();
}

export function openCard(id: string) {
    closed.delete(id);
    Settings.xcordCards = [id, ...Settings.xcordCards.filter(open => open !== id)].slice(0, MAX_OPEN);
    notify();
}

export function closeCard(id: string) {
    closed.add(id);
    Settings.xcordCards = Settings.xcordCards.filter(open => open !== id);
    notify();
}

/** Cards opened by hand come first, then the ones that appear by themselves. */
export function pickCards(list: Array<{ id: string; order: number; auto?: boolean; state: CardState; }>, opened: string[], hidden: Set<string>) {
    const rank = (id: string) => opened.includes(id) ? opened.indexOf(id) : MAX_OPEN;
    return list
        .filter(({ id, auto, state }) => state && !hidden.has(id) && (auto && state === "show" || opened.includes(id)))
        .sort((a, b) => rank(a.id) - rank(b.id) || a.order - b.order)
        .slice(0, MAX_OPEN)
        .sort((a, b) => a.order - b.order)
        .map(({ id }) => id);
}

/** The list never changes for a mounted caller (see the key given by withCards), so the hooks keep their order. */
function useCards(list: AccountCard[]) {
    const { xcordCards } = useSettings(["xcordCards"]);
    const states = list.map(card => ({ id: card.id, order: card.order, auto: card.auto, state: card.useCardState() }));
    return { states, visible: pickCards(states, xcordCards, closed) };
}

function withCards(Component: ComponentType<{ list: AccountCard[]; }>) {
    return function CardList() {
        const [, rerender] = useState(0);
        useEffect(() => {
            const refresh = () => rerender(n => n + 1);
            window.addEventListener(CHANGE_EVENT, refresh);
            return () => window.removeEventListener(CHANGE_EVENT, refresh);
        }, []);

        const list = [...cards.values()].sort((a, b) => a.order - b.order);
        return list.length ? <Component key={list.map(card => card.id).join()} list={list} /> : null;
    };
}

const Cards = withCards(({ list }) => {
    const { states, visible } = useCards(list);
    const idle = states.filter(({ state }) => state !== "show").map(({ id }) => id).join();
    useEffect(() => {
        for (const id of idle.split(",")) closed.delete(id);
    }, [idle]);

    return list.filter(card => visible.includes(card.id)).map(({ id, Card }) => (
        <ErrorBoundary noop key={id}><Card /></ErrorBoundary>
    ));
});

/** One line per card, to show or hide it. */
export const CardToggles = withCards(({ list }) => {
    const { states, visible } = useCards(list);
    return list.filter((_, i) => states[i].state).map(({ id, title, icon }) => {
        const isOpen = visible.includes(id);
        const waiting = !isOpen && states.some(entry => entry.id === id && entry.state === "show");
        return (
            <button key={id} type="button" aria-pressed={isOpen} data-waiting={waiting || undefined} onClick={() => isOpen ? closeCard(id) : openCard(id)}>
                <svg viewBox="0 0 24 24" width={18} height={18} fill="currentColor" aria-hidden="true"><path d={icon} /></svg>
                {title}
            </button>
        );
    });
});

/** Discord's account panel, with the cards on top of it. */
export function AccountPanel({ xcordOriginal: Original, ...props }: { xcordOriginal: ComponentType<any>; }) {
    return (
        <>
            <ErrorBoundary noop><Cards /></ErrorBoundary>
            <Original {...props} />
        </>
    );
}
