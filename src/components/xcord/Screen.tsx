/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./screen.css";

import { XCordMark } from "@components/XCordLogo";
import { React, ReactDOM, useEffect } from "@webpack/common";
import type { PropsWithChildren, ReactNode } from "react";

interface ScreenProps<T extends string> {
    name: string;
    subtitle: string;
    tabs: Array<{ id: T; label: string; count?: number; }>;
    tab: NoInfer<T>;
    onTab(tab: NoInfer<T>): void;
    /** Small text at the bottom of the sidebar. */
    foot?: ReactNode;
    /** Buttons in the header, next to the close button. */
    actions?: ReactNode;
    toast?: string;
    onDismissToast?(): void;
    onClose(): void;
}

const OPEN_EVENT = "xcord-open-inbox";

export function openInbox() {
    window.dispatchEvent(new Event(OPEN_EVENT));
}

export function useOpenInbox(open: () => void) {
    useEffect(() => {
        window.addEventListener(OPEN_EVENT, open);
        return () => window.removeEventListener(OPEN_EVENT, open);
    }, []);
}

/** A full-size xCord window: sidebar, header and content. */
export function Screen<T extends string>(props: PropsWithChildren<ScreenProps<T>>) {
    const { name, subtitle, tabs, tab, onTab, foot, actions, toast, onDismissToast, onClose, children } = props;

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            event.stopPropagation();
            onClose();
        };
        document.addEventListener("keydown", onKeyDown, true);
        return () => document.removeEventListener("keydown", onKeyDown, true);
    }, [onClose]);

    return ReactDOM.createPortal(
        <div className="xc-overlay" onMouseDown={event => event.target === event.currentTarget && onClose()}>
            <div className="xc-shell" role="dialog" aria-modal="true" aria-label={name}>
                <aside className="xc-sidebar">
                    <div className="xc-brand">
                        <XCordMark width={36} height={36} />
                        <div>
                            <strong>{name}</strong>
                            <span>{subtitle}</span>
                        </div>
                    </div>
                    <nav className="xc-nav">
                        {tabs.map(entry => (
                            <button
                                key={entry.id}
                                type="button"
                                className="xc-nav-item"
                                aria-current={tab === entry.id ? "page" : undefined}
                                onClick={() => onTab(entry.id)}
                            >
                                {entry.label}
                                {!!entry.count && <span className="xc-count">{entry.count}</span>}
                            </button>
                        ))}
                    </nav>
                    {foot && <div className="xc-foot">{foot}</div>}
                </aside>

                <main className="xc-main">
                    <header className="xc-header">
                        <h2>{tabs.find(entry => entry.id === tab)?.label}</h2>
                        {actions}
                        <button type="button" className="xc-close" aria-label="Fermer" onClick={onClose}>
                            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                            </svg>
                        </button>
                    </header>
                    {toast && <button type="button" className="xc-toast" title="Masquer" onClick={onDismissToast}>{toast}</button>}
                    <div className="xc-content">{children}</div>
                </main>
            </div>
        </div>,
        document.body
    );
}

export function Empty({ title, children }: PropsWithChildren<{ title: string; }>) {
    return (
        <div className="xc-empty">
            <strong>{title}</strong>
            {children && <span>{children}</span>}
        </div>
    );
}
