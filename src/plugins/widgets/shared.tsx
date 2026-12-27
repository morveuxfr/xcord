/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./widgets.css";

import { classes } from "@utils/misc";
import type { Channel, User } from "@vencord/discord-types";
import { findByPropsLazy, findStoreLazy } from "@webpack";
import { createRoot, GuildStore, IconUtils, React, ReactDOM, RelationshipStore, useEffect, useRef, UserStore, useState } from "@webpack/common";
import type { PropsWithChildren, ReactNode } from "react";

export const DM = 1;
export const GROUP_DM = 3;

export const VoiceChannelActions = findByPropsLazy("selectVoiceChannel", "selectPrivateChannel") as {
    selectVoiceChannel(channelId: string | null): void;
};
export const AudioActions = findByPropsLazy("setLocalVolume", "toggleSelfMute") as {
    setLocalVolume(userId: string, volume: number): void;
};
export const SpeakingStore = findStoreLazy("SpeakingStore") as { isSpeaking(userId: string): boolean; } & Record<string, any>;
const AckActions = findByPropsLazy("I_", "Uq") as { I_(channelId: string, location: string, immediate: boolean, force: boolean, messageId?: string): void; };

export const markRead = (channelId: string, messageId?: string) => AckActions.I_(channelId, "xCord Widget", false, false, messageId);

export const isPrivate = (channel?: Channel | null) => channel?.type === DM || channel?.type === GROUP_DM;

export function nameOf(user?: User | null) {
    if (!user) return "Utilisateur inconnu";
    return RelationshipStore.getNickname(user.id) || (user as any).globalName || user.username;
}

export function channelName(channel?: Channel | null) {
    if (!channel) return "Salon";
    if (!isPrivate(channel)) return channel.name;
    return channel.name || channel.recipients.map(id => nameOf(UserStore.getUser(id))).join(", ") || "Groupe";
}

export function placeName(channel?: Channel | null) {
    if (!channel) return "";
    return isPrivate(channel) ? "Message privé" : GuildStore.getGuild(channel.guild_id)?.name ?? "";
}

/** 5:07, or 1:05:07 past an hour. */
export function formatClock(ms: number) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const pad = (n: number) => String(n).padStart(2, "0");
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor(total / 60) % 60;
    return hours ? `${hours}:${pad(minutes)}:${pad(total % 60)}` : `${minutes}:${pad(total % 60)}`;
}

/** "dans 5 min", "dans 3 h", "dans 2 j". */
export function formatIn(at: number, now = Date.now()) {
    const minutes = Math.ceil((at - now) / 60_000);
    if (minutes <= 0) return "maintenant";
    if (minutes < 60) return `dans ${minutes} min`;
    if (minutes < 24 * 60) return `dans ${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${String(minutes % 60).padStart(2, "0")}` : ""}`;
    return `dans ${Math.round(minutes / 1440)} j`;
}

/** The current time, refreshed only while `every` is set. */
export function useNow(every: number | null) {
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        if (!every) return;
        setNow(Date.now());
        const id = setInterval(() => setNow(Date.now()), every);
        return () => clearInterval(id);
    }, [every]);
    return now;
}

/** State shared by a plugin and its components. */
export function createSignal<T>(value: T) {
    const listeners = new Set<() => void>();
    return {
        get: () => value,
        set(next: T) {
            value = next;
            listeners.forEach(listener => listener());
        },
        use(): T {
            const [, rerender] = useState(0);
            useEffect(() => {
                const listener = () => rerender(n => n + 1);
                listeners.add(listener);
                return () => void listeners.delete(listener);
            }, []);
            return value;
        }
    };
}

export function Icon({ d, size = 18 }: { d: string; size?: number; }) {
    return <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true"><path d={d} /></svg>;
}

export const Icons = {
    close: "M18.3 5.7 12 12l6.3 6.3-1.4 1.4L10.6 13.4 4.3 19.7l-1.4-1.4L9.2 12 2.9 5.7l1.4-1.4 6.3 6.3 6.3-6.3z",
    voice: "M12 3a1 1 0 0 0-1.7-.7L5.6 7H3a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h2.6l4.7 4.7A1 1 0 0 0 12 21V3Zm3.1 5.5a1 1 0 0 1 1.4 0 5 5 0 0 1 0 7 1 1 0 1 1-1.4-1.4 3 3 0 0 0 0-4.2 1 1 0 0 1 0-1.4Zm2.8-2.8a1 1 0 0 1 1.4 0 9 9 0 0 1 0 12.6 1 1 0 0 1-1.4-1.4 7 7 0 0 0 0-9.8 1 1 0 0 1 0-1.4Z",
    mixer: "M5 3h2v8H5V3Zm0 14h2v4H5v-4Zm-2-4h6v2H3v-2Zm8-10h2v4h-2V3Zm0 10h2v8h-2v-8ZM9 9h6v2H9V9Zm8-6h2v10h-2V3Zm0 16h2v2h-2v-2Zm-2-4h6v2h-6v-2Z",
    leave: "M12 9c-1.6 0-3.1.25-4.6.7v3.1c0 .4-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08a.96.96 0 0 1 0-1.41C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67a.96.96 0 0 1 0 1.41l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.1-.7-.28a11.3 11.3 0 0 0-2.67-1.85.99.99 0 0 1-.56-.9v-3.1C15.15 9.25 13.6 9 12 9Z",
    screen: "M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-6v2h3v2H7v-2h3v-2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm6 4v6l5-3-5-3Z",
    game: "M7.5 6h9a5.5 5.5 0 0 1 5.4 4.5l.9 5A3 3 0 0 1 17.6 18L16 16H8l-1.6 2a3 3 0 0 1-5.2-2.5l.9-5A5.5 5.5 0 0 1 7.5 6ZM7 9v1.5H5.5v2H7V14h2v-1.5h1.5v-2H9V9H7Zm9.5 0a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5Zm-2 2.5a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5Z",
    message: "M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-4.3 3.4A1 1 0 0 1 3 20.6V18a2 2 0 0 1-1-2V6a2 2 0 0 1 2-2Zm3 5v2h10V9H7Zm0 4v2h7v-2H7Z",
    friends: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0 2c-4 0-7 2.2-7 5.5V20h14v-1.5C16 15.2 13 13 9 13Zm7.5-2a3.5 3.5 0 0 0 0-7c-.5 0-1 .1-1.4.3a6 6 0 0 1 0 6.4c.4.2.9.3 1.4.3Zm.6 2.1c.6 1.4.9 2.9.9 5.4V20h4v-1.3c0-2.8-2-4.900-4.900-5.600Z",
    clock: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm1 5v4.600l3.200 3.200-1.400 1.400L11 12.400V7h2Z",
    event: "M7 2h2v2h6V2h2v2h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2V2ZM5 10v10h14V10H5Zm3 3h4v4H8v-4Z",
    timer: "M9 1h6v2H9V1Zm3 4a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm1 4v5.500h-2V9h2Zm6.300-4.700 1.900 1.900-1.300 1.300-1.900-1.900 1.300-1.300Z",
    notes: "M6 2h9l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm8 1.500V8h4.500L14 3.500ZM8 11v2h8v-2H8Zm0 4v2h6v-2H8Z",
    profile: "M4 4h7v7H4V4Zm9 0h7v7h-7V4ZM4 13h7v7H4v-7Zm12 0h2v3h3v2h-3v3h-2v-3h-3v-2h3v-3Z",
    reply: "M10 5 2 12l8 7v-4.500c5 0 8.500 1.500 11 5-1-6-4.500-10-11-10.500V5Z",
    focus: "M4 4h5v2H6v3H4V4Zm11 0h5v5h-2V6h-3V4ZM4 15h2v3h3v2H4v-5Zm14 0h2v5h-5v-2h3v-3Zm-6-6a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z",
    open: "M14 3h7v7h-2V6.400l-8.300 8.300-1.400-1.400L17.600 5H14V3ZM5 5h5v2H5v12h12v-5h2v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z",
    play: "M8 5.140v13.720a1 1 0 0 0 1.500.860l11-6.860a1 1 0 0 0 0-1.720l-11-6.860A1 1 0 0 0 8 5.140Z",
    pause: "M7 4h3.500v16H7zM13.500 4H17v16h-3.500z",
    stop: "M6 6h12v12H6z",
    skip: "M5 5.500v13a1 1 0 0 0 1.550.830L15 13.700v4.800h2.500v-13H15v4.800L6.550 4.670A1 1 0 0 0 5 5.500Z",
    edit: "m15.500 3.500 5 5L8 21H3v-5L15.500 3.500Z"
};

interface IconButtonProps {
    d: string;
    label: string;
    danger?: boolean;
    pressed?: boolean;
    disabled?: boolean;
    onClick(event: React.MouseEvent<HTMLButtonElement>): void;
}

export function IconButton({ d, label, danger, pressed, disabled, onClick }: IconButtonProps) {
    return (
        <button type="button" className={classes("xcord-w-icon", danger && "xcord-w-danger")} title={label} aria-label={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
            <Icon d={d} />
        </button>
    );
}

export function UserAvatar({ user, size = 32, speaking, status }: { user?: User | null; size?: number; speaking?: boolean; status?: string; }) {
    const src = user ? IconUtils.getUserAvatarURL(user, false, 80) : undefined;
    return (
        <span className="xcord-w-avatar" style={{ width: size, height: size }} data-speaking={speaking || undefined}>
            {src && <img src={src} alt="" />}
            {status && <i data-status={status} />}
        </span>
    );
}

interface WidgetProps {
    label: string;
    lead?: ReactNode;
    title: ReactNode;
    subtitle?: ReactNode;
    actions?: ReactNode;
    onOpen?(): void;
}

/** Same layout as the Spotify card: a picture, two lines, buttons, then the rest. */
export function Widget({ label, lead, title, subtitle, actions, onOpen, children }: PropsWithChildren<WidgetProps>) {
    const text = (
        <>
            <span className="xcord-w-title">{title}</span>
            {subtitle && <span className="xcord-w-sub">{subtitle}</span>}
        </>
    );

    return (
        <section className="xcord-w" aria-label={label}>
            <div className="xcord-w-top">
                {lead}
                {onOpen
                    ? <button type="button" className="xcord-w-text" onClick={onOpen}>{text}</button>
                    : <div className="xcord-w-text">{text}</div>}
                {actions}
            </div>
            {children}
        </section>
    );
}

/** A menu above a button, closed by a click elsewhere or Escape. */
export function PopMenu({ anchor, onClose, children }: PropsWithChildren<{ anchor: HTMLElement; onClose(): void; }>) {
    const box = useRef<HTMLDivElement>(null);
    const rect = anchor.getBoundingClientRect();
    const above = rect.top - 14;
    const below = window.innerHeight - rect.bottom - 14;
    const side = below >= above ? { top: rect.bottom + 6, maxHeight: below } : { bottom: window.innerHeight - rect.top + 6, maxHeight: above };

    useEffect(() => {
        const onDown = (event: MouseEvent) => {
            const target = event.target as Node;
            if (!box.current?.contains(target) && !anchor.contains(target)) onClose();
        };
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            event.stopPropagation();
            onClose();
        };
        document.addEventListener("mousedown", onDown, true);
        document.addEventListener("keydown", onKey, true);
        return () => {
            document.removeEventListener("mousedown", onDown, true);
            document.removeEventListener("keydown", onKey, true);
        };
    }, [anchor]);

    return ReactDOM.createPortal(
        <div ref={box} className="xcord-pop" style={{ left: Math.max(8, Math.min(rect.left, window.innerWidth - 248)), ...side }}>{children}</div>,
        document.body
    );
}

/** Something drawn outside Discord's own tree. Returns the function that removes it. */
export function mount(element: ReactNode, parent: HTMLElement = document.body) {
    const container = document.createElement("div");
    container.className = "xcord-root";
    parent.append(container);
    const root = createRoot(container);
    root.render(element);
    return () => {
        root.unmount();
        container.remove();
    };
}

/** Stays inside the window, whatever its size became. */
export function clampSpot(x: number, y: number, box: { width: number; height: number; }, view: { width: number; height: number; }) {
    const fit = (value: number, size: number, room: number) => Math.round(Math.max(8, Math.min(value, room - size - 8)));
    return { x: fit(x, box.width, view.width), y: fit(y, box.height, view.height) };
}
