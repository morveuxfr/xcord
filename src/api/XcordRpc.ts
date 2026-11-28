/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addProfileBadge, BadgePosition, BadgeRarity, type BadgeUserArgs, type DirectoryBadge, type ProfileBadge } from "@api/Badges";
import { get, set } from "@api/DataStore";
import { Logger } from "@utils/Logger";
import { AuthenticationStore, PresenceStore, RestAPI } from "@webpack/common";

const RPC_STATE_KEY = "xcord-rpc-state";
const BADGE_HIDDEN_KEY = "xcord-badge-hidden";
const USER_REGISTRY_KEY = "xcord-user-registry";
const USER_REGISTRY_URL = "https://raw.githubusercontent.com/morveuxfr/xcord/main/xcord-users.json";
const USER_REGISTRY_REFRESH_MS = 10 * 60 * 1000;
const AUTO_MARKER_KEY = "xcord-auto-marker";
const AUTO_MARKER = "\u200B\u2060\u200B";
export const XCORD_RPC_EVENT = "xcord-rpc-update";
const SETTINGS_PATH = "/users/@me/settings";
const OWNER_USER_ID = "1558180826406060143";
const DEFAULT_RPC_TEXT = "Using xCord";
const MAX_STATUS_LENGTH = 128;

const logger = new Logger("xCord:RPC", "#5865F2");

interface CustomStatus {
    text: string;
    emoji_id?: string | null;
    emoji_name?: string | null;
    expires_at_ms?: string | null;
}

interface RpcState {
    active?: boolean;
    lastText?: string;
    originalStatus?: CustomStatus | null;
}

interface SettingsResponse {
    body?: {
        custom_status?: CustomStatus | null;
    };
}

let rpcState: RpcState = {};
let hiddenBadges = new Set<string>();
let knownXcordUsers = new Set<string>();
let registryLoaded = false;
let loadPromise: Promise<void> | undefined;
let applying = false;

const BADGE_ASSETS = "https://raw.githubusercontent.com/morveuxfr/xcord/main/assets/badges";
const BADGE_ASSET_VERSION = "2";
const OWNER_ICON = `${BADGE_ASSETS}/owner.svg?v=${BADGE_ASSET_VERSION}`;
const DEVELOPER_ICON = `${BADGE_ASSETS}/developer.svg?v=${BADGE_ASSET_VERSION}`;
const USER_ICON = `${BADGE_ASSETS}/user.svg?v=${BADGE_ASSET_VERSION}`;

function normalizeStatus(status: unknown): CustomStatus | null {
    if (!status || typeof status !== "object") return null;
    const s = status as Record<string, unknown>;
    return {
        text: typeof s.text === "string" ? s.text : "",
        emoji_id: typeof s.emoji_id === "string" ? s.emoji_id : null,
        emoji_name: typeof s.emoji_name === "string" ? s.emoji_name : null,
        expires_at_ms: typeof s.expires_at_ms === "string" ? s.expires_at_ms : "0"
    };
}

function notifyRpcUpdate() {
    if (typeof window !== "undefined") window.dispatchEvent(new Event(XCORD_RPC_EVENT));
}

export function loadXcordRpc(): Promise<void> {
    return loadPromise ??= (async () => {
        try {
            const stored = await get(RPC_STATE_KEY) as RpcState | undefined;
            rpcState = stored && typeof stored === "object" ? stored : {};
        } catch (error) {
            logger.error("Chargement RPC impossible", error);
            rpcState = {};
        }

        try {
            const storedHidden = await get(BADGE_HIDDEN_KEY) as string[] | undefined;
            hiddenBadges = new Set(Array.isArray(storedHidden) ? storedHidden.filter(id => typeof id === "string") : []);
        } catch (error) {
            logger.error("Chargement badges masqués impossible", error);
            hiddenBadges = new Set();
        }
    })();
}

async function getCurrentCustomStatus() {
    const response = await RestAPI.get({ url: SETTINGS_PATH }) as SettingsResponse;
    return normalizeStatus(response?.body?.custom_status);
}

async function patchCustomStatus(status: CustomStatus) {
    await RestAPI.patch({
        url: SETTINGS_PATH,
        body: {
            custom_status: {
                text: status.text,
                emoji_id: status.emoji_id ?? null,
                emoji_name: status.emoji_name ?? null,
                expires_at_ms: status.expires_at_ms ?? "0"
            }
        }
    });
}

export async function applyXcordAutoMarker() {
    const current = await getCurrentCustomStatus();
    if ((current?.text ?? "").includes(AUTO_MARKER)) return;

    const stored = await get<{ original: CustomStatus | null }>(AUTO_MARKER_KEY);
    const original = stored?.original ?? current;
    const visibleText = original?.text ?? "";
    const markerText = `${visibleText.slice(0, MAX_STATUS_LENGTH - AUTO_MARKER.length)}${AUTO_MARKER}`;

    await patchCustomStatus({
        text: markerText,
        emoji_id: original?.emoji_id ?? null,
        emoji_name: original?.emoji_name ?? null,
        expires_at_ms: "0"
    });

    await set(AUTO_MARKER_KEY, { original });
}

export async function applyXcordRpc(enabled: boolean, text: string) {
    if (applying) return;

    await loadXcordRpc();
    applying = true;

    try {
        if (enabled) {
            const rpcText = text.trim().slice(0, MAX_STATUS_LENGTH) || DEFAULT_RPC_TEXT;
            if (!rpcState.active && rpcState.originalStatus == null) {
                rpcState.originalStatus = await getCurrentCustomStatus();
            }

            await patchCustomStatus({
                text: rpcText,
                emoji_id: null,
                emoji_name: null,
                expires_at_ms: "0"
            });

            rpcState = {
                ...rpcState,
                active: true,
                lastText: rpcText
            };
        } else {
            await patchCustomStatus(rpcState.originalStatus ?? {
                text: "",
                emoji_id: null,
                emoji_name: null,
                expires_at_ms: "0"
            });

            rpcState = {
                active: false,
                lastText: undefined,
                originalStatus: undefined
            };
        }

        await set(RPC_STATE_KEY, rpcState);
        notifyRpcUpdate();
    } catch (error) {
        logger.error("Application RPC impossible", error);
        throw error;
    } finally {
        applying = false;
    }
}

export function getXcordRpcStatus() {
    return {
        active: Boolean(rpcState.active),
        text: rpcState.lastText ?? DEFAULT_RPC_TEXT
    };
}

function parseUserRegistry(raw: unknown): string[] {
    if (typeof raw !== "object" || raw === null || !Array.isArray((raw as any).users)) return [];

    return (raw as any).users
        .filter((id: unknown): id is string => typeof id === "string" && /^\d{17,20}$/.test(id))
        .map((id: string) => id.trim());
}

export function getKnownXcordUserIds() {
    return [...knownXcordUsers];
}

export async function loadXcordUserRegistry() {
    try {
        const cached = await get<string[]>(USER_REGISTRY_KEY);
        if (Array.isArray(cached)) knownXcordUsers = new Set(cached.filter(id => /^\d{17,20}$/.test(id)));

        const res = await fetch(USER_REGISTRY_URL, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);

        const ids = parseUserRegistry(await res.json());
        knownXcordUsers = new Set(ids);
        await set(USER_REGISTRY_KEY, ids);
    } catch (error) {
        logger.error("Registre utilisateurs xCord indisponible", error);
    }

    if (!registryLoaded) {
        registryLoaded = true;
        setInterval(() => void loadXcordUserRegistry(), USER_REGISTRY_REFRESH_MS);
    }
}

export function isXcordOwner(userId?: string) {
    return Boolean(userId) && userId === OWNER_USER_ID;
}

export function userHasXcord(userId?: string) {
    if (!userId) return false;
    if (userId === AuthenticationStore.getId()) return true;
    if (knownXcordUsers.has(userId)) return true;

    const activities = PresenceStore.getActivities(userId) ?? [];
    return activities.some(activity => {
        const text = [
            activity?.name,
            activity?.state,
            activity?.details,
            activity?.application_id
        ].filter(Boolean).join(" ");
        return text.includes(AUTO_MARKER) || /xCord/i.test(text);
    });
}

const ownerBadge: ProfileBadge = {
    id: "xcord-owner",
    description: "Owner xCord",
    name: "Owner xCord",
    detail: "Propriétaire du projet xCord.",
    infoLabel: "xCord",
    rarity: BadgeRarity.MYTHIC,
    iconSrc: OWNER_ICON,
    largeIconSrc: OWNER_ICON,
    link: "https://github.com/morveuxfr/xcord",
    position: BadgePosition.START
};

const developerBadge: ProfileBadge = {
    id: "xcord-developer",
    description: "Devlopper xCord",
    name: "Devlopper xCord",
    detail: "Développeur du projet xCord.",
    infoLabel: "xCord",
    rarity: BadgeRarity.MYTHIC,
    iconSrc: DEVELOPER_ICON,
    largeIconSrc: DEVELOPER_ICON,
    link: "https://github.com/morveuxfr/xcord",
    position: BadgePosition.START
};

function buildXcordIdentityBadges(userId: string): ProfileBadge[] {
    const badges: ProfileBadge[] = [];
    if (isXcordOwner(userId)) badges.push(ownerBadge, developerBadge);

    if (userHasXcord(userId)) {
        const { active, text } = getXcordRpcStatus();
        badges.push({
            id: "xcord-user",
            description: active && userId === AuthenticationStore.getId()
                ? `Utilisateur xCord · RPC : ${text}`
                : "Utilisateur xCord",
            name: "Utilisateur xCord",
            detail: "Utilise xCord sur ce compte.",
            infoLabel: "xCord",
            rarity: BadgeRarity.RARE,
            iconSrc: USER_ICON,
            largeIconSrc: USER_ICON,
            link: "https://github.com/morveuxfr/xcord",
            position: BadgePosition.START
        });
    }

    return badges;
}

export function getXcordIdentityBadges(userId?: string) {
    return userId ? buildXcordIdentityBadges(userId) : [];
}

export const XCORD_BADGE_IDS = ["xcord-owner", "xcord-developer", "xcord-user"] as const;

export function isXcordBadgeId(badgeId: unknown): badgeId is (typeof XCORD_BADGE_IDS)[number] {
    return typeof badgeId === "string" && (XCORD_BADGE_IDS as readonly string[]).includes(badgeId);
}

export function isXcordBadgeHidden(badgeId: string, pendingHidden?: unknown) {
    if (hiddenBadges.has(badgeId)) return true;

    return Array.isArray(pendingHidden) && pendingHidden.some(id => String(id) === badgeId);
}

export function setXcordHiddenBadgeIds(ids: string[]) {
    hiddenBadges = new Set(ids.filter(isXcordBadgeId));
    return set(BADGE_HIDDEN_KEY, [...hiddenBadges]);
}

export function getXcordDirectoryBadge(badgeId: unknown, userId?: string) {
    if (!isXcordBadgeId(badgeId) || !userId) return undefined;
    return getXcordDirectoryBadges(userId).find(b => b.badge_id === badgeId);
}

export function getXcordDirectoryBadges(userId?: string, pendingHidden?: unknown): DirectoryBadge[] {
    if (!userId) return [];

    return buildXcordIdentityBadges(userId).map(badge => ({
        badge_id: badge.id,
        name: badge.name ?? badge.description ?? badge.id,
        description: badge.detail ?? badge.description ?? badge.name ?? badge.id,
        info_label: badge.infoLabel ?? "xCord",
        rarity: badge.rarity ?? BadgeRarity.COMMON,
        simple_icon_url: badge.iconSrc!,
        complex_icon_static_url: badge.largeIconSrc ?? badge.iconSrc!,
        obtained_at: badge.obtainedAt,
        is_earnable: false,
        owned: true,
        hidden: isXcordBadgeHidden(badge.id, pendingHidden),
        tiers: []
    }));
}

const xcordIdentityBadge: ProfileBadge = {
    id: "xcord-identity-wrapper",
    getBadges: ({ userId }: BadgeUserArgs) => userId ? buildXcordIdentityBadges(userId) : [],
    position: BadgePosition.START
};

export function registerXcordIdentityBadges() {
    addProfileBadge(xcordIdentityBadge);
}
