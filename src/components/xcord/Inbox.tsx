/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as DataStore from "@api/DataStore";
import { HOUR, jumpToMessage, removeReminders, rescheduleReminder, useReminders } from "@api/Reminders";
import { Button } from "@components/Button";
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
    ReadStateStore,
    RelationshipStore,
    useEffect,
    useMemo,
    UserStore,
    useState,
    useStateFromStores
} from "@webpack/common";

import { Empty, Screen } from "./Screen";

type Category = "all" | "reminders" | "mentions" | "messages" | "requests" | "invites" | "server" | "favorites" | "history";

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
    /** Where it leads. Missing from entries saved by older versions. */
    channelId?: string;
    messageId?: string;
    guildId?: string;
    userId?: string;
    inviteCode?: string;
    iconUrl?: string;
}

const FAVORITES_KEY = "xcord-inbox-favorites";
const READ_KEY = "xcord-inbox-read";
const HISTORY_KEY = "xcord-inbox-history";

const logger = new Logger("xCord:Inbox", "#5865f2");

const CATEGORIES: Array<{ id: Category; label: string; }> = [
    { id: "all", label: "Tout" },
    { id: "reminders", label: "Rappels" },
    { id: "mentions", label: "Mentions" },
    { id: "messages", label: "Messages privés" },
    { id: "requests", label: "Demandes d'amis" },
    { id: "invites", label: "Invitations" },
    { id: "server", label: "Serveurs" },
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
            preview: String(message?.content ?? (mentions > 0 ? `${mentions} mention${mentions > 1 ? "s" : ""}` : "Conversation non lue")),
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

/** Older history entries only kept an id such as "channel:123", which still says where most of them lead. */
function legacyTarget(id: string): Pick<HistoryEntry, "channelId" | "userId"> {
    const [kind, value] = id.split(":");
    if (kind === "channel") return { channelId: value };
    if (kind === "request") return { userId: value };
    return {};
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
    const [toast, setToast] = useState("");
    const [favorites, setFavorites] = usePersistentSet(FAVORITES_KEY);
    const [readIds, setReadIds] = usePersistentSet(READ_KEY);
    const [history, setHistory] = useState<HistoryEntry[]>([]);
    const reminders = useReminders();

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

    const loading = safe(() => Boolean(InboxStore?.isLoading), false);

    const refresh = () => {
        if (!inboxActions) {
            setToast("Discord ne permet pas d'actualiser sur ce compte.");
            return;
        }
        const started = safe(() => inboxActions!.loadMoreInbox({ preload: false }), false);
        setToast(started ? "Actualisation lancée." : "Tout est déjà chargé.");
    };

    const markRead = (item: InboxItem) => {
        if (item.category === "reminders") {
            void removeReminders([item.id]);
            return;
        }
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
        void removeReminders(visibleIds);
        const channels = [...new Set(filtered.filter(item => item.category !== "reminders").map(item => item.channelId).filter(Boolean))];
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
        setToast(visibleIds.length > 1 ? `${visibleIds.length} éléments marqués comme lus.` : "Marqué comme lu.");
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
                {
                    id: item.id,
                    title: item.title,
                    subtitle: item.subtitle,
                    preview: item.preview,
                    timestamp: Date.now(),
                    channelId: item.channelId,
                    messageId: item.messageId,
                    guildId: item.guildId,
                    userId: item.userId,
                    inviteCode: item.inviteCode,
                    iconUrl: item.iconUrl
                },
                ...current.filter(entry => entry.id !== item.id)
            ].slice(0, 50);
            void DataStore.set(HISTORY_KEY, next).catch(error => logger.error("Failed to save history", error));
            return next;
        });
    };

    const openItem = (item: InboxItem) => {
        const reachable = item.channelId
            ? safe(() => Boolean(ChannelStore.getChannel(item.channelId!)), false)
            : Boolean(item.userId || item.guildId);
        if (!reachable) {
            setToast("Cette conversation n'est plus accessible.");
            return;
        }

        addHistory(item);
        if (category !== "history") markRead(item);
        onClose();

        // These point at a precise message, which may be far up in the channel.
        if (item.channelId && (category === "history" || item.category === "reminders")) {
            jumpToMessage({ guildId: item.guildId, channelId: item.channelId, messageId: item.messageId });
            return;
        }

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

    const reminderItems = reminders.filter(reminder => reminder.fired).map((reminder): InboxItem => ({
        id: reminder.id,
        groupKey: "reminders",
        category: "reminders",
        title: reminder.author,
        subtitle: "Rappel",
        preview: reminder.preview,
        timestamp: reminder.at,
        unread: true,
        channelId: reminder.channelId,
        messageId: reminder.messageId,
        guildId: reminder.guildId,
        searchText: `${reminder.author} ${reminder.preview}`.toLowerCase()
    }));
    const allItems = [...reminderItems, ...rawItems.filter(item => !readIds.has(item.id) || favorites.has(item.id))];
    const historyItems: InboxItem[] = history.map(entry => ({
        ...legacyTarget(entry.id),
        ...entry,
        groupKey: "history",
        category: "server",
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
        <article className={`xc-card xi-card${item.unread ? " xi-unread" : ""}`} key={item.id}>
            <button type="button" className="xi-open" onClick={() => openItem(item)}>
                <span className="xi-avatar" aria-hidden="true">
                    {item.iconUrl ? <img src={item.iconUrl} alt="" /> : item.title.slice(0, 1).toUpperCase()}
                </span>
                <span className="xi-text">
                    <span className="xi-title">
                        {item.title}
                        <time dateTime={new Date(item.timestamp).toISOString()}>{formatDate(item.timestamp)}</time>
                    </span>
                    <span>{[item.subtitle, item.preview].filter(Boolean).join(" · ")}</span>
                </span>
            </button>
            {category !== "history" && <div className="xi-actions">
                {item.category === "requests" && item.userId && <>
                    <Button size="small" onClick={() => {
                        safe(() => RelationshipActions.acceptFriendRequest(item.userId!), false);
                        markRead(item);
                        setToast("Demande acceptée.");
                    }}>Accepter</Button>
                    <Button size="small" variant="secondary" onClick={() => {
                        safe(() => RelationshipActions.cancelFriendRequest(item.userId!), false);
                        markRead(item);
                        setToast("Demande refusée.");
                    }}>Refuser</Button>
                </>}
                {item.category === "reminders" ? <>
                    <Button size="small" onClick={() => markRead(item)}>Terminé</Button>
                    <Button size="small" variant="secondary" onClick={() => {
                        void rescheduleReminder(item.id, Date.now() + HOUR);
                        setToast("Rappel repoussé d'une heure.");
                    }}>Dans 1 heure</Button>
                </> : <>
                    <Button size="small" variant="secondary" onClick={() => markRead(item)}>Marquer comme lu</Button>
                    <Button size="small" variant="secondary" aria-pressed={favorites.has(item.id)} onClick={() => toggleFavorite(item.id)}>
                        {favorites.has(item.id) ? "Retirer des favoris" : "Favori"}
                    </Button>
                </>}
            </div>}
        </article>
    );

    const groupLabel = (key: string) => {
        const first = groups.find(group => group.key === key)?.items[0];
        if (category === "history") return "Historique";
        const label = CATEGORIES.find(entry => entry.id === first?.category)?.label ?? "";
        return first?.subtitle ? `${label} · ${first.subtitle}` : label;
    };

    return (
        <Screen
            name="Inbox"
            subtitle="Tout ce que tu as raté"
            tabs={CATEGORIES.map(entry => ({ ...entry, count: entry.id === "history" ? 0 : countFor(entry.id) }))}
            tab={category}
            onTab={setCategory}
            onClose={onClose}
            toast={toast}
            onDismissToast={() => setToast("")}
            foot={loading && "Chargement…"}
            actions={<>
                <Button size="small" variant="secondary" onClick={() => setGrouped(value => !value)}>{grouped ? "Ne plus regrouper" : "Regrouper"}</Button>
                <Button size="small" variant="secondary" onClick={refresh}>Actualiser</Button>
                <Button size="small" disabled={!filtered.length || category === "history"} onClick={markAllRead}>Tout marquer comme lu</Button>
            </>}
        >
            <input
                type="search"
                className="xc-input xi-search"
                aria-label="Rechercher dans l'Inbox"
                value={query}
                placeholder="Rechercher une personne, un serveur ou un message"
                onChange={event => setQuery(event.target.value)}
            />
            {groups.map(group => (
                <section className="xi-group" key={group.key || "all"}>
                    {group.key && <h3>{groupLabel(group.key)}</h3>}
                    <div className="xi-cards">{group.items.map(renderCard)}</div>
                </section>
            ))}
            {!filtered.length && (query.trim()
                ? <Empty title="Aucun résultat">Essaie un autre mot.</Empty>
                : <Empty title="Tu es à jour">Rien à lire ici pour le moment.</Empty>)}
        </Screen>
    );
}

export default InboxDashboard;
