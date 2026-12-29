/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./dmSidePanel.css";

import ErrorBoundary from "@components/ErrorBoundary";
import { openImageModal, sendMessage } from "@utils/discord";
import { classes } from "@utils/misc";
import type { Channel, Message } from "@vencord/discord-types";
import { ChannelStore, FluxDispatcher, IconUtils, MessageActions, MessageRequestStore, MessageStore, NavigationRouter, Parser, PresenceStore, React, ReadStateStore, SelectedChannelStore, TypingStore, useEffect, useLayoutEffect, useMemo, useRef, UserStore, useState, useStateFromStores } from "@webpack/common";

import { pluginSettings } from "../index";
import { definePlugin } from "../types";
import { channelName, clampSpot, createSignal, GROUP_DM, Icon, IconButton, Icons, isPrivate, markRead, mount, nameOf, PopMenu, UserAvatar } from "./shared";

const NAME = "DmSidePanel";
const SHOWN_MESSAGES = 50;
const GROUP_GAP = 7 * 60_000;
const MIN = { width: 210, height: 220 };
/** Kept free around the window. */
const MARGIN = 8;
/** Pointer travel under which a press is a click. */
const CLICK_SLOP = 4;
const LISTED_CHANNELS = 40;

const CHEVRON = "M6.7 8.3 12 13.6l5.3-5.3 1.4 1.4L12 16.4 5.3 9.7l1.4-1.4Z";

const STATUS_NAMES: Record<string, string> = { online: "En ligne", idle: "Absent", dnd: "Ne pas déranger", offline: "Hors ligne" };

/** The conversation in the panel, or null when it is closed. */
export const sideChannel = createSignal<string | null>(null);
/** What was being typed, kept when the panel closes. */
const drafts = new Map<string, string>();

let selected: string | undefined;
let unmount: (() => void) | undefined;

interface Box {
    width: number;
    height: number;
    /** Distance from the right and bottom edges. */
    x: number;
    y: number;
}

const DEFAULT_BOX: Box = { width: 232, height: 340, x: 20, y: 28 };

interface Size {
    width: number;
    height: number;
}

const clamp = (value: number, min: number, max: number) => Math.round(Math.max(min, Math.min(value, max)));

/** The window keeps a usable size and never leaves the screen. */
export function fitBox(box: Box, view: Size): Box {
    const width = clamp(box.width, MIN.width, Math.max(MIN.width, view.width - 2 * MARGIN));
    const height = clamp(box.height, MIN.height, Math.max(MIN.height, view.height - 2 * MARGIN));
    return { width, height, ...clampSpot(box.x, box.y, { width, height }, view) };
}

const EDGES = ["n", "s", "e", "w", "ne", "nw", "se", "sw"] as const;

/** Moves one edge or corner, named like a compass. The opposite side stays where it is. */
export function resizeBox(box: Box, edge: string, dx: number, dy: number, view: Size): Box {
    const next = { ...box };
    if (edge.includes("w")) next.width = clamp(box.width - dx, MIN.width, view.width - box.x - MARGIN);
    if (edge.includes("e")) next.width = clamp(box.width + dx, MIN.width, box.width + box.x - MARGIN);
    if (edge.includes("n")) next.height = clamp(box.height - dy, MIN.height, view.height - box.y - MARGIN);
    if (edge.includes("s")) next.height = clamp(box.height + dy, MIN.height, box.height + box.y - MARGIN);
    if (edge.includes("e")) next.x = box.x + box.width - next.width;
    if (edge.includes("s")) next.y = box.y + box.height - next.height;
    return next;
}

const viewSize = () => ({ width: window.innerWidth, height: window.innerHeight });

/** Follows the pointer until it is released, with the distance since the start. */
function followPointer(event: React.PointerEvent<HTMLElement>, onMove: (dx: number, dy: number) => void, onEnd: () => void) {
    event.preventDefault();
    const el = event.currentTarget;
    const { clientX, clientY } = event;
    const move = (e: PointerEvent) => onMove(e.clientX - clientX, e.clientY - clientY);
    el.setPointerCapture(event.pointerId);
    el.addEventListener("pointermove", move);
    el.addEventListener("lostpointercapture", () => {
        el.removeEventListener("pointermove", move);
        onEnd();
    }, { once: true });
}

const timeOf = (message: Message) => new Date(message.timestamp as any).getTime();
const formatTime = (at: number) => new Date(at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

function formatDay(at: number) {
    const date = new Date(at);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    if (date.toDateString() === today.toDateString()) return "Aujourd'hui";
    if (date.toDateString() === yesterday.toDateString()) return "Hier";
    return date.toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
}

function systemText(message: Message) {
    // 0: message, 19: reply, 20 and 23: app commands. The rest is written by Discord.
    if ([0, 19, 20, 23].includes(message.type)) return null;
    if (message.type === 3) return "Appel";
    if (message.type === 6) return "A épinglé un message";
    return message.content || "Message de Discord";
}

/** Parsed once per message: the whole list is drawn again for each new one. */
function Content({ message }: { message: Message; }) {
    const parsed = useMemo(() => Parser.parse(message.content, true, { channelId: message.channel_id, messageId: message.id }), [message]);
    return (
        <div className="xcord-side-content">
            {parsed}
            {message.editedTimestamp && <span className="xcord-side-edited"> (modifié)</span>}
        </div>
    );
}

function MessageBody({ message }: { message: Message; }) {
    const system = systemText(message);
    if (system) return <em className="xcord-side-system">{system}</em>;

    const stickers: Array<{ name: string; }> = (message as any).stickerItems ?? [];
    const gifs = message.embeds?.filter((embed: any) => embed.type === "gifv" || embed.type === "image") ?? [];
    // Discord hides a link that is only there for its GIF.
    const onlyGif = gifs.length > 0 && /^https?:\/\/\S+$/.test(message.content);

    return (
        <>
            {message.type === 19 && <span className="xcord-side-reply">En réponse à un message</span>}
            {message.content && !onlyGif && <Content message={message} />}
            {message.attachments?.map(file => file.content_type?.startsWith("image/") ? (
                <button key={file.id} type="button" className="xcord-side-image" aria-label={`Agrandir ${file.filename}`} onClick={() => openImageModal({ url: file.url, original: file.url, width: file.width, height: file.height })}>
                    <img src={file.proxy_url} alt="" loading="lazy" />
                </button>
            ) : (
                <a key={file.id} className="xcord-side-file" href={file.url} target="_blank" rel="noreferrer">{file.filename}</a>
            ))}
            {gifs.map((embed: any, i) => {
                const image = embed.thumbnail ?? embed.image;
                return image && <span key={i} className="xcord-side-image"><img src={image.proxyURL ?? image.url} alt="" loading="lazy" /></span>;
            })}
            {stickers.map(sticker => <em key={sticker.name} className="xcord-side-system">Sticker : {sticker.name}</em>)}
        </>
    );
}

function Messages({ channelId }: { channelId: string; }) {
    const list = useStateFromStores([MessageStore], () => MessageStore.getMessages(channelId), [channelId]);
    const unread = useStateFromStores([ReadStateStore], () => ReadStateStore.hasUnread(channelId), [channelId]);
    const box = useRef<HTMLOListElement>(null);
    const atBottom = useRef(true);

    // Discord drops the new messages of a channel in this state. It also happens while the panel is open, on every reconnection.
    const stale = !list?.ready || list.hasMoreAfter;
    useEffect(() => {
        if (stale) void MessageActions.fetchMessages({ channelId, limit: SHOWN_MESSAGES });
    }, [channelId, stale]);

    const messages = (list?._array ?? []).slice(-SHOWN_MESSAGES);
    const lastId = messages.at(-1)?.id;

    useLayoutEffect(() => {
        const el = box.current;
        if (!el) return;
        const stick = () => { if (atBottom.current) el.scrollTop = el.scrollHeight; };
        stick();
        // Pictures load later and push the end further down.
        el.addEventListener("load", stick, true);
        return () => el.removeEventListener("load", stick, true);
    }, [channelId, lastId]);

    // Same rule as Discord: read once its end is on screen in a focused window.
    useEffect(() => {
        const ack = () => {
            if (unread && atBottom.current && document.hasFocus() && box.current?.offsetParent) markRead(channelId, lastId);
        };
        ack();
        window.addEventListener("focus", ack);
        return () => window.removeEventListener("focus", ack);
    }, [channelId, lastId, unread]);

    if (!messages.length) {
        return <div className="xcord-side-empty">{list?.ready ? "Aucun message pour l'instant." : "Chargement des messages…"}</div>;
    }

    return (
        <ol
            className="xcord-side-list"
            ref={box}
            tabIndex={0}
            aria-label="Messages"
            onScroll={event => {
                const el = event.currentTarget;
                atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
                if (atBottom.current && unread && document.hasFocus()) markRead(channelId, lastId);
            }}
        >
            {messages.map((message, i) => {
                const previous = messages[i - 1];
                const at = timeOf(message);
                const newDay = !previous || new Date(timeOf(previous)).toDateString() !== new Date(at).toDateString();
                const first = newDay || previous.author.id !== message.author.id || at - timeOf(previous) > GROUP_GAP;

                return (
                    <React.Fragment key={message.id}>
                        {newDay && <li className="xcord-side-day" aria-hidden="true">{formatDay(at)}</li>}
                        {/* Discord's own id: "Vider la conversation" hides messages with it, here as well. */}
                        <li
                            id={`chat-messages-${channelId}-${message.id}`}
                            className={classes("xcord-side-msg", first && "xcord-side-first", (message as any).deleted && "xcord-side-deleted", message.state === "SEND_FAILED" && "xcord-side-failed")}
                        >
                            {first && <UserAvatar user={message.author} size={24} />}
                            {first && <div className="xcord-side-author"><strong>{nameOf(message.author)}</strong><time>{formatTime(at)}</time></div>}
                            <MessageBody message={message} />
                            {message.state === "SEND_FAILED" && <span className="xcord-side-error">Pas envoyé. Ouvre le MP pour réessayer.</span>}
                        </li>
                    </React.Fragment>
                );
            })}
        </ol>
    );
}

function Composer({ channel, name }: { channel: Channel; name: string; }) {
    const [text, setText] = useState(drafts.get(channel.id) ?? "");

    const change = (value: string) => {
        setText(value);
        if (value) drafts.set(channel.id, value);
        else drafts.delete(channel.id);
    };

    return (
        <textarea
            className="xcord-side-input"
            rows={1}
            maxLength={2000}
            value={text}
            placeholder={`Écrire à ${name}`}
            aria-label={`Écrire à ${name}`}
            onChange={event => change(event.currentTarget.value)}
            onKeyDown={event => {
                // Discord must not react to what is typed here, but its Ctrl shortcuts still work.
                if (!event.ctrlKey && !event.altKey && !event.metaKey) event.stopPropagation();
                if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
                event.preventDefault();
                if (!text.trim()) return;
                // Not held back until the channel is loaded.
                void sendMessage(channel.id, { content: text.trim() }, false);
                change("");
            }}
        />
    );
}

function ChannelAvatar({ channel, status }: { channel: Channel; status?: string; }) {
    if (channel.type !== GROUP_DM) return <UserAvatar user={UserStore.getUser(channel.recipients[0])} size={24} status={status} />;

    const icon = IconUtils.getChannelIconURL({ id: channel.id, icon: channel.icon, applicationId: undefined, size: 80 } as any);
    return (
        <span className="xcord-w-avatar xcord-side-group" style={{ width: 24, height: 24 }}>
            {icon ? <img src={icon} alt="" /> : <Icon d={Icons.friends} size={16} />}
        </span>
    );
}

/** The other private conversations, most recent first. */
function ChannelPicker({ current, close }: { current: string; close(): void; }) {
    const [query, setQuery] = useState("");
    const channels = useStateFromStores([ChannelStore, MessageRequestStore], () => ChannelStore.getSortedPrivateChannels().filter(channel => !MessageRequestStore.isMessageRequest(channel.id)), [], (a, b) => a.length === b.length && a.every((channel, i) => channel === b[i]));
    const unread = useStateFromStores([ReadStateStore], () => channels.filter(channel => ReadStateStore.hasUnread(channel.id)).map(channel => channel.id).join(), [channels]).split(",");

    const wanted = query.trim().toLowerCase();
    const found = channels
        .filter(channel => !wanted || [channelName(channel), ...channel.recipients.map(id => UserStore.getUser(id)?.username ?? "")].some(name => name.toLowerCase().includes(wanted)))
        .slice(0, LISTED_CHANNELS);

    const open = (id: string) => { sideChannel.set(id); close(); };

    return (
        <>
            <input
                className="xcord-w-input xcord-side-search"
                autoFocus
                value={query}
                placeholder="Chercher une conversation"
                aria-label="Chercher une conversation"
                onChange={event => setQuery(event.currentTarget.value)}
                onKeyDown={event => {
                    event.stopPropagation();
                    if (event.key === "Enter" && found.length) open(found[0].id);
                }}
            />
            {found.map(channel => (
                <button key={channel.id} type="button" aria-pressed={channel.id === current} data-waiting={unread.includes(channel.id) || undefined} onClick={() => open(channel.id)}>
                    <ChannelAvatar channel={channel} />
                    <span className="xcord-side-name">{channelName(channel)}</span>
                </button>
            ))}
            {!found.length && <div className="xcord-pop-title">Aucune conversation trouvée.</div>}
        </>
    );
}

function Header({ channel, name, onDrag }: { channel: Channel; name: string; onDrag(event: React.PointerEvent<HTMLElement>, onClick: () => void): void; }) {
    const user = channel.type === GROUP_DM ? null : UserStore.getUser(channel.recipients[0]);
    const status = useStateFromStores([PresenceStore], () => user ? PresenceStore.getStatus(user.id) : undefined, [user?.id]);
    const typing = useStateFromStores([TypingStore], () => Object.keys(TypingStore.getTypingUsers(channel.id)).filter(id => id !== UserStore.getCurrentUser()?.id).length, [channel.id]);
    const title = useRef<HTMLButtonElement>(null);
    const [picking, setPicking] = useState(false);
    const toggle = () => setPicking(open => !open);

    return (
        <header
            className="xcord-side-head"
            onPointerDown={event => {
                const target = event.target as Element;
                // React also reports presses in the list, which is drawn elsewhere on the page.
                if (event.button !== 0 || !event.currentTarget.contains(target) || target.closest(".xcord-w-icon")) return;
                // The name moves the window as well: only a press without movement opens the list.
                onDrag(event, () => { if (title.current?.contains(target)) toggle(); });
            }}
        >
            <button
                ref={title}
                type="button"
                className="xcord-side-title"
                title="Changer de conversation"
                aria-label={`${name}, changer de conversation`}
                aria-expanded={picking}
                // The mouse is handled above; this is the keyboard.
                onClick={event => { if (event.detail === 0) toggle(); }}
            >
                <ChannelAvatar channel={channel} status={status} />
                <span className="xcord-side-who">
                    <strong>{name}</strong>
                    <span>{typing ? "Écrit…" : user ? STATUS_NAMES[status ?? "offline"] ?? "Hors ligne" : `${channel.recipients.length + 1} membres`}</span>
                </span>
                <Icon d={CHEVRON} size={16} />
            </button>
            <IconButton d={Icons.open} label="Ouvrir la conversation" onClick={() => NavigationRouter.transitionTo(`/channels/@me/${channel.id}`)} />
            <IconButton d={Icons.close} label="Fermer" onClick={() => sideChannel.set(null)} />
            {picking && title.current && (
                <PopMenu anchor={title.current} onClose={() => setPicking(false)}>
                    <ChannelPicker current={channel.id} close={() => setPicking(false)} />
                </PopMenu>
            )}
        </header>
    );
}

function Panel() {
    const channelId = sideChannel.use();
    const channel = useStateFromStores([ChannelStore], () => channelId ? ChannelStore.getChannel(channelId) : undefined, [channelId]);
    const settings = pluginSettings<{ box?: Box; }>(NAME);
    const [box, setBox] = useState(() => ({ ...DEFAULT_BOX, ...settings.box }));
    const [, redraw] = useState(0);

    useEffect(() => {
        const onResize = () => redraw(n => n + 1);
        window.addEventListener("resize", onResize);
        return () => window.removeEventListener("resize", onResize);
    }, []);

    if (!channel) return null;
    const name = channelName(channel);
    // Discord's official account does not take messages.
    const readOnly = (channel as any).isSystemDM?.();
    const shown = fitBox(box, viewSize());

    const drag = (event: React.PointerEvent<HTMLElement>, change: (dx: number, dy: number) => Box, onClick?: () => void) => {
        let next: Box | undefined;
        followPointer(
            event,
            (dx, dy) => { if (next || Math.hypot(dx, dy) >= CLICK_SLOP) setBox(next = change(dx, dy)); },
            () => { if (next) settings.box = next; else onClick?.(); }
        );
    };

    return (
        <aside className="xcord-side" style={{ width: shown.width, height: shown.height, right: shown.x, bottom: shown.y }} aria-label={`Conversation avec ${name}`}>
            {EDGES.map(edge => (
                <div
                    key={edge}
                    className="xcord-side-edge"
                    data-edge={edge}
                    onPointerEnter={event => event.currentTarget.parentElement!.setAttribute("data-edge-hover", "")}
                    onPointerLeave={event => event.currentTarget.parentElement!.removeAttribute("data-edge-hover")}
                    onPointerDown={event => drag(event, (dx, dy) => resizeBox(shown, edge, dx, dy, viewSize()))}
                />
            ))}
            <Header channel={channel} name={name} onDrag={(event, onClick) => drag(event, (dx, dy) => fitBox({ ...shown, x: shown.x - dx, y: shown.y - dy }, viewSize()), onClick)} />
            <Messages key={channel.id} channelId={channel.id} />
            {!readOnly && <Composer key={`composer-${channel.id}`} channel={channel} name={name} />}
        </aside>
    );
}

/**
 * Discord's whole layout, to float above it and still go under its settings.
 * Not inside the row with the page: that one is a grid, and one more child there takes the page's space.
 */
function findLayout() {
    return document.querySelector<HTMLElement>("[class*='base_'] > [class*='content_']:has(> [class*='page_'])")?.parentElement;
}

function ensureMounted(attempt = 0) {
    if (document.querySelector(".xcord-side-root")) return;
    unmount?.();
    unmount = undefined;

    const layout = findLayout();
    if (!layout) {
        // Discord rebuilds its layout when it reconnects.
        if (attempt < 10) setTimeout(() => sideChannel.get() && ensureMounted(attempt + 1), 300);
        return;
    }
    unmount = mount(<ErrorBoundary noop><Panel /></ErrorBoundary>, layout);
    layout.lastElementChild!.classList.add("xcord-side-root");
}

export function openSide(channelId: string) {
    sideChannel.set(channelId);
    ensureMounted();
}

/** What the panel becomes when another channel is opened. */
export function nextSide(current: string | null, from: string | undefined, to: { guildId?: string | null; channelId?: string | null; }, isDm: (id?: string) => boolean) {
    if (!to.guildId) return null;
    return isDm(from) ? from! : current;
}

function onChannelSelect({ guildId, channelId, fromChannelId }: { guildId?: string | null; channelId?: string | null; fromChannelId?: string | null; }) {
    const next = nextSide(sideChannel.get(), fromChannelId ?? selected, { guildId, channelId }, id => !!id && isPrivate(ChannelStore.getChannel(id)));
    selected = channelId ?? undefined;
    if (next) openSide(next);
    else sideChannel.set(null);
}

export default definePlugin({
    name: NAME,
    title: "MP à droite",
    description: "Quand tu passes d'un MP à un serveur, la conversation reste ouverte dans une petite fenêtre en bas à droite. Tire son en-tête pour la déplacer, un bord ou un coin pour changer sa taille, et clique sur le nom pour changer de conversation.",
    category: "widgets",
    enabledByDefault: true,

    start() {
        selected = SelectedChannelStore?.getChannelId?.();
        FluxDispatcher.subscribe("CHANNEL_SELECT", onChannelSelect);
    },

    stop() {
        FluxDispatcher.unsubscribe("CHANNEL_SELECT", onChannelSelect);
        sideChannel.set(null);
        unmount?.();
        unmount = undefined;
    }
});
