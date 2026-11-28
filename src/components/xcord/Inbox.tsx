/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as DataStore from "@api/DataStore";
import { Logger } from "@utils/Logger";
import { RelationshipType } from "@vencord/discord-types/enums";
import { findByPropsLazy, findStoreLazy, waitFor } from "@webpack";
import {
    ChannelRouter,
    ChannelStore,
    GuildStore,
    IconUtils,
    InviteStore,
    MessageStore,
    NavigationRouter,
    React,
    ReactDOM,
    ReadStateStore,
    RelationshipStore,
    useEffect,
    useMemo,
    UserStore,
    useState,
    useStateFromStores
} from "@webpack/common";

type Category = "all" | "mentions" | "messages" | "requests" | "invites" | "server" | "favorites" | "history";

interface InboxItem {
    id: string;
    groupKey: string;
    category: Exclude<Category, "all" | "favorites" | "history">;
    title: string;
    subtitle: string;
    preview: string;
    timestamp: number;
    unread: boolean;
    channelId?: string;
    messageId?: string;
    guildId?: string;
    userId?: string;
    inviteCode?: string;
    iconUrl?: string;
    searchText: string;
}

interface HistoryEntry {
    id: string;
    title: string;
    subtitle: string;
    preview: string;
    timestamp: number;
}

const FAVORITES_KEY = "xcord-inbox-favorites";
const READ_KEY = "xcord-inbox-read";
const HISTORY_KEY = "xcord-inbox-history";

const logger = new Logger("xCord:Inbox", "#5865f2");

const CATEGORIES: Array<{ id: Category; label: string; }> = [
    { id: "all", label: "Tout" },
    { id: "mentions", label: "Mentions" },
    { id: "messages", label: "Messages privés" },
    { id: "requests", label: "Demandes d'amis" },
    { id: "invites", label: "Invitations" },
    { id: "server", label: "Notifications des serveurs" },
    { id: "favorites", label: "Favoris" },
    { id: "history", label: "Historique" }
];

const InboxStore = findStoreLazy("NotificationsInboxStore") as any;
const AckActions = findByPropsLazy("I_", "Uq") as { I_: Function; Uq: Function; };
const PrivateChannelActions = findByPropsLazy("openPrivateChannel", "getDMChannel") as { openPrivateChannel: Function; };
const RelationshipActions = findByPropsLazy("acceptFriendRequest", "cancelFriendRequest", "sendRequest") as {
    acceptFriendRequest(userId: string): unknown;
    cancelFriendRequest(userId: string): unknown;
};
const GuildActions = findByPropsLazy("joinGuild", "transitionToGuildSync") as {
    joinGuild(inviteCode: string): Promise<unknown>;
    transitionToGuildSync(guildId: string): Promise<unknown> | void;
};

let inboxActions: {
    loadMoreInbox(options?: Record<string, unknown>): boolean;
    inboxItemClick(options?: Record<string, unknown>): unknown;
} | null = null;
waitFor(["loadMoreInbox", "inboxItemClick"], actions => {
    inboxActions = actions;
});

function safe<T>(fn: () => T, fallback: T): T {
    try {
        return fn() ?? fallback;
    } catch {
        return fallback;
    }
}

function toTimestamp(value: unknown): number {
    if (value instanceof Date) return value.getTime();
    if (typeof value === "number") return value > 1e12 ? value : value * 1000;
    if (typeof value === "string") {
        const parsed = Date.parse(value);
        if (!Number.isNaN(parsed)) return parsed;
    }
    return Date.now();
}

function displayName(user: any): string {
    if (!user) return "Utilisateur inconnu";
    return user.globalName || user.displayName || user.username || "Utilisateur inconnu";
}

function getUserIcon(user: any): string | undefined {
    if (!user) return undefined;
    return safe(() => IconUtils.getUserAvatarURL(user, true, 64), undefined);
}

function getGuildIcon(guild: any): string | undefined {
    if (!guild?.icon) return undefined;
    return safe(() => IconUtils.getGuildIconURL({ id: guild.id, icon: guild.icon, size: 64, canAnimate: true }), undefined);
}

function getMessagesArray(channelId?: string): any[] {
    if (!channelId) return [];
    return safe(() => {
        const raw: any = MessageStore?.getMessages?.(channelId);
        if (!raw) return [];
        if (Array.isArray(raw)) return raw;
        if (typeof raw.toArray === "function") return raw.toArray();
        if (raw instanceof Map) return [...raw.values()];
        return Object.values(raw);
    }, [] as any[]);
}

function getLastMessage(channelId?: string): any | undefined {
    const messages = getMessagesArray(channelId);
    return messages[messages.length - 1];
}

function channelTitle(channel: any): string {
    if (!channel) return "Conversation";
    if (channel.guild_id) return `#${channel.name ?? "salon"}`;

    const recipients = (channel.recipients ?? [])
        .map((id: string) => UserStore?.getUser?.(id))
        .filter(Boolean);
    if (recipients.length) return recipients.map(displayName).join(", ");
    return channel.name || "Conversation privée";
}

function makeSearchText(item: Omit<InboxItem, "searchText">): string {
    return [item.title, item.subtitle, item.preview, item.inviteCode ?? "", item.channelId ?? "", item.guildId ?? ""]
        .join(" ")
        .toLowerCase();
}

function addItem(map: Map<string, InboxItem>, item: Omit<InboxItem, "searchText">) {
    if (!map.has(item.id)) map.set(item.id, { ...item, searchText: makeSearchText(item) });
}

function collectInboxItems(): InboxItem[] {
    const map = new Map<string, InboxItem>();
    const sourceMessages: any[] = [];
    const channelsWithItems = new Set<string>();
    const currentUserId = safe(() => UserStore?.getCurrentUser?.()?.id as string | undefined, undefined);

    const nativeMessages = safe<any[]>(() => InboxStore?.getInboxMessages?.() ?? [], []);
    sourceMessages.push(...nativeMessages);

    const channelIds = new Set<string>(safe<string[]>(() => ChannelStore?.getChannelIds?.() ?? [], []));
    for (const channel of safe<any[]>(() => ChannelStore?.getSortedPrivateChannels?.() ?? [], [])) {
        if (channel?.id) channelIds.add(channel.id);
    }
    for (const id of safe<string[]>(() => ReadStateStore?.getMentionChannelIds?.() ?? [], [])) {
        if (id) channelIds.add(id);
    }

    for (const channelId of channelIds) {
        const channel = safe(() => ChannelStore?.getChannel?.(channelId), undefined);
        if (!channel) continue;

        const unread = safe(() => Boolean(ReadStateStore?.hasUnread?.(channelId)), false);
        const mentions = safe(() => Number(ReadStateStore?.getMentionCount?.(channelId) ?? 0), 0);
        if (!unread && !mentions) continue;

        const message = getLastMessage(channelId);
        if (message) sourceMessages.push(message);

        const guild = channel.guild_id ? safe(() => GuildStore?.getGuild?.(channel.guild_id), undefined) : undefined;
        const isDM = !channel.guild_id || channel.type === 1 || channel.type === 3;
        const title = channelTitle(channel);
        const subtitle = isDM ? "Messages privés" : guild?.name ?? "Serveur";
        const timestamp = toTimestamp(message?.timestamp ?? ReadStateStore?.lastMessageTimestamp?.(channelId));

        channelsWithItems.add(channelId);
        addItem(map, {
            id: `channel:${channelId}`,
            groupKey: `${isDM ? "messages" : "server"}:${guild?.id ?? channelId}`,
            category: isDM ? "messages" : mentions > 0 ? "mentions" : "server",
            title,
            subtitle,
            preview: String(message?.content ?? (mentions > 0 ? `${mentions} mention(s)` : "Conversation non lue")),
            timestamp,
            unread: true,
            channelId,
            messageId: message?.id ? String(message.id) : safe(() => ReadStateStore?.lastMessageId?.(channelId) as string | undefined, undefined),
            guildId: guild?.id ?? channel.guild_id ?? undefined,
            iconUrl: isDM
                ? getUserIcon(channel.recipients?.map((id: string) => UserStore?.getUser?.(id)).find(Boolean))
                : getGuildIcon(guild)
        });
    }

    for (const message of sourceMessages) {
        const channelId = String(message?.channel_id ?? message?.channelId ?? "");
        if (!channelId || channelsWithItems.has(channelId)) continue;

        const channel = safe(() => ChannelStore?.getChannel?.(channelId), undefined);
        const guild = channel?.guild_id ? safe(() => GuildStore?.getGuild?.(channel.guild_id), undefined) : undefined;
        const author = message?.author?.id ? safe(() => UserStore?.getUser?.(message.author.id), message.author) : message?.author;
        const content = String(message?.content ?? "");
        const isDM = !channel?.guild_id || channel?.type === 1 || channel?.type === 3;
        const isMention = Boolean(
            currentUserId && content.includes(`<@${currentUserId}>`)
            || /@(?:everyone|here)\b/i.test(content)
            || safe(() => Number(ReadStateStore?.getMentionCount?.(channelId) ?? 0) > 0, false)
        );

        addItem(map, {
            id: `message:${String(message?.id ?? channelId)}`,
            groupKey: `${isDM ? "messages" : "server"}:${guild?.id ?? channelId}`,
            category: isDM ? "messages" : isMention ? "mentions" : "server",
            title: displayName(author),
            subtitle: isDM ? "Messages privés" : guild?.name ?? channelTitle(channel),
            preview: content.slice(0, 240),
            timestamp: toTimestamp(message?.timestamp),
            unread: true,
            channelId,
            messageId: message?.id ? String(message.id) : undefined,
            guildId: guild?.id ?? channel?.guild_id ?? undefined,
            iconUrl: getUserIcon(author)
        });
    }

    const users = safe<Record<string, any>>(() => UserStore?.getUsers?.() ?? {}, {});
    for (const [id, user] of Object.entries(users)) {
        const type = safe(() => RelationshipStore?.getRelationshipType?.(id), 0);
        if (type !== RelationshipType.INCOMING_REQUEST && type !== RelationshipType.OUTGOING_REQUEST) continue;

        const incoming = type === RelationshipType.INCOMING_REQUEST;
        addItem(map, {
            id: `request:${id}`,
            groupKey: `requests:${id}`,
            category: "requests",
            title: displayName(user),
            subtitle: incoming ? "Demande d'ami reçue" : "Demande d'ami envoyée",
            preview: safe(() => String(RelationshipStore?.getNote?.(id) ?? ""), ""),
            timestamp: toTimestamp(safe(() => RelationshipStore?.getSince?.(id), undefined)),
            unread: incoming,
            userId: id,
            iconUrl: getUserIcon(user)
        });
    }

    const inviteRegex = /(?:https?:\/\/(?:discord\.gg|discord(?:app)?\.com\/invite)\/)([\w-]+)/gi;
    for (const message of sourceMessages) {
        const content = String(message?.content ?? "");
        inviteRegex.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = inviteRegex.exec(content)) !== null) {
            const code = match[1];
            const invite = safe(() => {
                const inviteStore: any = InviteStore;
                const direct = inviteStore?.getInvite?.(code);
                if (direct) return direct;
                return inviteStore?.getInvites?.()?.get?.(code);
            }, undefined);
            if (!invite) continue;

            const channelId = String(message?.channel_id ?? message?.channelId ?? "");
            const channel = channelId ? safe(() => ChannelStore?.getChannel?.(channelId), undefined) : undefined;
            const guild = invite.guild ?? (channel?.guild_id ? safe(() => GuildStore?.getGuild?.(channel.guild_id), undefined) : undefined);

            addItem(map, {
                id: `invite:${code}:${String(message?.id ?? "")}`,
                groupKey: `invites:${guild?.id ?? code}`,
                category: "invites",
                title: guild?.name ?? `Invitation ${code}`,
                subtitle: invite.inviter ? `Par ${displayName(invite.inviter)}` : "Invitation reçue",
                preview: content.slice(0, 240),
                timestamp: toTimestamp(message?.timestamp),
                unread: true,
                channelId: channelId || undefined,
                messageId: message?.id ? String(message.id) : undefined,
                guildId: guild?.id ?? undefined,
                inviteCode: code,
                iconUrl: getGuildIcon(guild) ?? getUserIcon(invite.inviter)
            });
        }
    }

    return [...map.values()].sort((a, b) => b.timestamp - a.timestamp);
}

function formatDate(timestamp: number) {
    if (!timestamp) return "—";
    const diff = Date.now() - timestamp;
    if (diff >= 0 && diff < 60_000) return "à l'instant";
    if (diff >= 0 && diff < 3_600_000) return `il y a ${Math.floor(diff / 60_000)} min`;
    if (diff >= 0 && diff < 86_400_000) return `il y a ${Math.floor(diff / 3_600_000)} h`;
    if (diff >= 0 && diff < 604_800_000) return `il y a ${Math.floor(diff / 86_400_000)} j`;
    return new Date(timestamp).toLocaleString();
}

function usePersistentSet(key: string) {
    const [value, setValue] = useState(() => new Set<string>());

    useEffect(() => {
        void DataStore.get<string[]>(key).then(values => {
            if (Array.isArray(values)) setValue(new Set(values));
        }).catch(error => logger.error(`Failed to load ${key}`, error));
    }, [key]);

    const update = (updater: (current: Set<string>) => Set<string>) => {
        setValue(current => {
            const next = updater(current);
            void DataStore.set(key, [...next]).catch(error => logger.error(`Failed to save ${key}`, error));
            return next;
        });
    };
    return [value, update] as const;
}

function InboxDashboard({ onClose }: { onClose(): void; }) {
    const [category, setCategory] = useState<Category>("all");
    const [query, setQuery] = useState("");
    const [grouped, setGrouped] = useState(false);
    const [focusMode, setFocusMode] = useState(false);
    const [toast, setToast] = useState("");
    const [favorites, setFavorites] = usePersistentSet(FAVORITES_KEY);
    const [readIds, setReadIds] = usePersistentSet(READ_KEY);
    const [history, setHistory] = useState<HistoryEntry[]>([]);

    useEffect(() => {
        void DataStore.get<HistoryEntry[]>(HISTORY_KEY).then(entries => {
            if (Array.isArray(entries)) setHistory(entries);
        }).catch(error => logger.error("Failed to load history", error));
    }, []);

    const stores = useMemo(() => [
        InboxStore,
        ChannelStore,
        UserStore,
        RelationshipStore,
        ReadStateStore,
        MessageStore,
        InviteStore,
        GuildStore
    ].filter(Boolean), [InboxStore, ChannelStore, UserStore, RelationshipStore, ReadStateStore, MessageStore, InviteStore, GuildStore]);

    const rawItems = useStateFromStores(
        stores,
        collectInboxItems,
        null,
        (oldItems, newItems) => oldItems.length === newItems.length && oldItems.every((item, index) => {
            const next = newItems[index];
            return item.id === next?.id && item.timestamp === next?.timestamp && item.unread === next?.unread;
        })
    );

    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") onClose();
        };
        document.addEventListener("keydown", onKeyDown);
        return () => document.removeEventListener("keydown", onKeyDown);
    }, [onClose]);

    const loading = safe(() => Boolean(InboxStore?.isLoading), false);

    const refresh = () => {
        if (!inboxActions) {
            setToast("La boîte native Discord n'est pas disponible pour ce compte.");
            return;
        }
        const started = safe(() => inboxActions!.loadMoreInbox({ preload: false }), false);
        setToast(started ? "Actualisation Discord lancée." : "Aucune actualisation supplémentaire disponible.");
    };

    const markRead = (item: InboxItem) => {
        const { channelId } = item;
        if (channelId) {
            const messageId = item.messageId ?? safe(() => ReadStateStore?.lastMessageId?.(channelId) as string | undefined, undefined);
            safe(() => {
                AckActions.I_(channelId, "xCord Inbox", false, false, messageId);
                return true;
            }, false);
        }
        setReadIds(current => new Set(current).add(item.id));
    };

    const markAllRead = () => {
        const visibleIds = filtered.map(item => item.id);
        const channels = [...new Set(filtered.map(item => item.channelId).filter(Boolean))];
        for (const channelId of channels) {
            const messageId = safe(() => ReadStateStore?.lastMessageId?.(channelId!) as string | undefined, undefined);
            safe(() => {
                AckActions.I_(channelId!, "xCord Inbox", false, false, messageId);
                return true;
            }, false);
        }
        setReadIds(current => {
            const next = new Set(current);
            for (const id of visibleIds) next.add(id);
            return next;
        });
        setToast(`${visibleIds.length} élément(s) marqué(s) comme lu.`);
    };

    const toggleFavorite = (id: string) => {
        setFavorites(current => {
            const next = new Set(current);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const addHistory = (item: InboxItem) => {
        setHistory(current => {
            const next = [
                { id: item.id, title: item.title, subtitle: item.subtitle, preview: item.preview, timestamp: Date.now() },
                ...current.filter(entry => entry.id !== item.id)
            ].slice(0, 50);
            void DataStore.set(HISTORY_KEY, next).catch(error => logger.error("Failed to save history", error));
            return next;
        });
    };

    const openItem = (item: InboxItem) => {
        addHistory(item);
        markRead(item);
        onClose();

        if (item.channelId) {
            safe(() => {
                ChannelRouter.transitionToChannel(item.channelId!);
                inboxActions?.inboxItemClick({
                    message: { id: item.messageId },
                    channel: { id: item.channelId },
                    isUnread: item.unread,
                    track: false
                });
                return true;
            }, false);
            return;
        }

        if (item.userId) {
            safe(() => {
                PrivateChannelActions.openPrivateChannel({ recipientIds: [item.userId], location: "xCord Inbox" });
                return true;
            }, false);
            return;
        }

        const { guildId } = item;
        if (guildId) {
            safe(() => {
                const guild = GuildStore?.getGuild?.(guildId);
                if (guild) NavigationRouter.transitionToGuild(guildId);
                else if (item.inviteCode) void GuildActions.joinGuild(item.inviteCode);
                return true;
            }, false);
        }
    };

    const allItems = rawItems.filter(item => !readIds.has(item.id) || favorites.has(item.id));
    const historyItems: InboxItem[] = history.map(entry => ({
        id: entry.id,
        groupKey: "history",
        category: "server",
        title: entry.title,
        subtitle: "Historique",
        preview: entry.preview,
        timestamp: entry.timestamp,
        unread: false,
        searchText: `${entry.title} ${entry.subtitle} ${entry.preview}`.toLowerCase()
    }));

    const sourceItems = category === "history" ? historyItems : category === "favorites"
        ? allItems.filter(item => favorites.has(item.id))
        : category === "all" ? allItems : allItems.filter(item => item.category === category);

    const filtered = sourceItems.filter(item => !query.trim() || item.searchText.includes(query.trim().toLowerCase()));
    const groups = useMemo(() => {
        if (!grouped) return [{ key: "", items: filtered }];
        const map = new Map<string, InboxItem[]>();
        for (const item of filtered) {
            const key = `${item.category}:${item.groupKey}`;
            if (!map.has(key)) map.set(key, []);
            map.get(key)!.push(item);
        }
        return [...map.entries()].map(([key, items]) => ({ key, items }));
    }, [filtered, grouped]);

    const countFor = (id: Category) => {
        if (id === "all") return allItems.length;
        if (id === "favorites") return allItems.filter(item => favorites.has(item.id)).length;
        if (id === "history") return history.length;
        return allItems.filter(item => item.category === id).length;
    };

    const renderCard = (item: InboxItem) => (
        <article className={`xi-card ${item.unread ? "unread" : ""}`} key={item.id}>
            <div className="xi-avatar">
                {item.iconUrl ? <img src={item.iconUrl} alt="" /> : <span>{item.title.slice(0, 1).toUpperCase()}</span>}
            </div>
            <div className="xi-card-body">
                <div className="xi-card-head">
                    <strong>{item.title}</strong>
                    <time dateTime={new Date(item.timestamp).toISOString()}>{formatDate(item.timestamp)}</time>
                </div>
                <div className="xi-card-subtitle">{item.subtitle}</div>
                <p className="xi-card-preview">{item.preview || "Aucun aperçu disponible."}</p>
                <div className="xi-card-actions">
                    <button type="button" onClick={() => openItem(item)}>Ouvrir</button>
                    <button type="button" onClick={() => markRead(item)}>Marquer lu</button>
                    <button
                        type="button"
                        className={favorites.has(item.id) ? "active" : ""}
                        onClick={() => toggleFavorite(item.id)}
                    >
                        {favorites.has(item.id) ? "Retirer des favoris" : "Favori"}
                    </button>
                    {item.category === "requests" && item.userId && <>
                        <button type="button" onClick={() => {
                            safe(() => RelationshipActions.acceptFriendRequest(item.userId!), false);
                            markRead(item);
                            setToast("Demande acceptée.");
                        }}>Accepter</button>
                        <button type="button" onClick={() => {
                            safe(() => RelationshipActions.cancelFriendRequest(item.userId!), false);
                            markRead(item);
                            setToast("Demande refusée.");
                        }}>Refuser</button>
                    </>}
                    {item.category === "invites" && item.guildId && (
                        <button type="button" onClick={() => {
                            const { guildId } = item;
                            if (!guildId) return;
                            safe(() => {
                                NavigationRouter.transitionToGuild(guildId);
                                return true;
                            }, false);
                            markRead(item);
                            onClose();
                        }}>Ouvrir le serveur</button>
                    )}
                </div>
            </div>
        </article>
    );

    return ReactDOM.createPortal(
        <div className="xi-overlay" role="dialog" aria-modal="true" aria-label="xCord Inbox">
            <div className={`xi-shell ${focusMode ? "focus" : ""}`}>
                <aside className="xi-sidebar">
                    <div className="xi-brand">
                        <div className="xi-mark" aria-hidden="true" />
                        <div>
                            <strong>Inbox</strong>
                            <span>xCord</span>
                        </div>
                    </div>
                    <nav className="xi-nav">
                        {CATEGORIES.map(entry => (
                            <button
                                type="button"
                                key={entry.id}
                                className={`xi-nav-item ${category === entry.id ? "active" : ""}`}
                                onClick={() => setCategory(entry.id)}
                            >
                                <span>{entry.label}</span>
                                <span className="xi-count">{countFor(entry.id)}</span>
                            </button>
                        ))}
                    </nav>
                    <div className="xi-sidebar-foot">
                        {loading ? "Lecture Discord..." : `${allItems.length} élément(s) accessible(s)`}
                    </div>
                </aside>

                <main className="xi-main">
                    <header className="xi-header">
                        <div>
                            <h2>{CATEGORIES.find(entry => entry.id === category)?.label}</h2>
                            <span>Notifications réelles issues des stores Discord</span>
                        </div>
                        <div className="xi-header-actions">
                            <button type="button" onClick={refresh}>Actualiser</button>
                            <button type="button" onClick={markAllRead}>Tout marquer lu</button>
                            <button type="button" className={grouped ? "active" : ""} onClick={() => setGrouped(value => !value)}>Regrouper</button>
                            <button type="button" className={focusMode ? "active" : ""} onClick={() => setFocusMode(value => !value)}>Concentration</button>
                            <button type="button" className="xi-icon" aria-label="Fermer" onClick={onClose}>×</button>
                        </div>
                    </header>

                    <div className="xi-search">
                        <input
                            value={query}
                            placeholder="Rechercher un utilisateur, un serveur ou un contenu..."
                            onChange={event => setQuery(event.target.value)}
                        />
                    </div>

                    {toast && <div className="xi-toast" onClick={() => setToast("")}>{toast}</div>}

                    <div className="xi-content">
                        {groups.map(group => (
                            <section className="xi-group" key={group.key || "all"}>
                                {group.key && <h3>{group.key}</h3>}
                                <div className="xi-cards">
                                    {group.items.map(renderCard)}
                                </div>
                            </section>
                        ))}
                        {!filtered.length && (
                            <div className="xi-empty">
                                <strong>Aucune notification accessible ici.</strong>
                                <span>Les données affichées proviennent uniquement des stores Discord disponibles.</span>
                            </div>
                        )}
                    </div>
                </main>
            </div>
        </div>,
        document.body
    );
}

export default InboxDashboard;
