/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { addProfileBadge, BadgePosition, BadgeRarity, type BadgeUserArgs, type DirectoryBadge, type ProfileBadge } from "@api/Badges";
import { get, set } from "@api/DataStore";
import { Settings } from "@api/Settings";
import { Logger } from "@utils/Logger";
import { AuthenticationStore, PresenceStore, RestAPI } from "@webpack/common";

const RPC_STATE_KEY = "xcord-rpc-state";
const BADGE_HIDDEN_KEY = "xcord-badge-hidden";
const USER_REGISTRY_KEY = "xcord-user-registry";
const USER_REGISTRY_URL = "https://raw.githubusercontent.com/morveuxfr/xcord/main/xcord-users.json";
const USER_REGISTRY_REFRESH_MS = 10 * 60 * 1000;
const AUTO_MARKER = "\u200B\u2060\u200B";
export const XCORD_RPC_EVENT = "xcord-rpc-update";
const SETTINGS_PATH = "/users/@me/settings";
const OWNER_USER_ID = "1558180826406060143";
const DEFAULT_RPC_TEXT = "Using Vyx";
const OLD_DEFAULT_RPC_TEXT = "Using xCord";
const MAX_STATUS_LENGTH = 128;

const logger = new Logger("Vyx:RPC", "#5865F2");

interface CustomStatus {
    text: string;
    emoji_id?: string | null;
    emoji_name?: string | null;
    expires_at_ms?: string | null;
}

interface RpcState {
    /** the custom status text Vyx last wrote, so we can tell our own writes apart */
    applied?: string;
    /** the status the user had before Vyx touched it */
    originalStatus?: CustomStatus | null;
    rpcActive?: boolean;
    markerActive?: boolean;
    lastText?: string;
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
let syncing: Promise<void> | null = null;
let syncQueued = false;

const BADGE_ASSETS = "https://raw.githubusercontent.com/morveuxfr/xcord/main/assets/badges";
const BADGE_ASSET_VERSION = "4";
const OWNER_ICON = `${BADGE_ASSETS}/owner.svg?v=${BADGE_ASSET_VERSION}`;
const DEVELOPER_ICON = `${BADGE_ASSETS}/developer.svg?v=${BADGE_ASSET_VERSION}`;
const USER_ICON = `${BADGE_ASSETS}/user.svg?v=${BADGE_ASSET_VERSION}`;

const EMPTY_STATUS: CustomStatus = { text: "", emoji_id: null, emoji_name: null, expires_at_ms: "0" };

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

function sameStatus(a: CustomStatus | null, b: CustomStatus | null) {
    return (a?.text ?? "") === (b?.text ?? "")
        && (a?.emoji_id ?? null) === (b?.emoji_id ?? null)
        && (a?.emoji_name ?? null) === (b?.emoji_name ?? null);
}

function stripMarker(text: string | undefined) {
    return (text ?? "").split(AUTO_MARKER).join("");
}

export function hasXcordMarker(text: string | undefined) {
    return typeof text === "string" && text.includes(AUTO_MARKER);
}

function notifyRpcUpdate() {
    if (typeof window !== "undefined") window.dispatchEvent(new Event(XCORD_RPC_EVENT));
}

export function loadXcordRpc(): Promise<void> {
    return loadPromise ??= (async () => {
        if (Settings.xcordRpcText === OLD_DEFAULT_RPC_TEXT) Settings.xcordRpcText = DEFAULT_RPC_TEXT;

        try {
            const stored = await get(RPC_STATE_KEY) as (RpcState & { active?: boolean; }) | undefined;
            rpcState = stored && typeof stored === "object" ? stored : {};

            // Older builds tracked the RPC separately and never recorded what they wrote.
            // Recover it from the legacy fields so the first sync does not mistake the RPC
            // text for the status the user had chosen.
            if (rpcState.applied == null && stored?.active && stored.lastText) {
                rpcState.applied = stored.lastText;
            }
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

function wantsRpc() {
    return Settings.xcordRpcEnabled === true;
}

function wantsMarker() {
    return Settings.xcordStatusBadge === true;
}

function rpcText() {
    return (Settings.xcordRpcText ?? "").trim().slice(0, MAX_STATUS_LENGTH) || DEFAULT_RPC_TEXT;
}

/**
 * Builds the custom status Vyx wants right now: the user's own status, optionally
 * replaced by the RPC text, optionally carrying the invisible marker other Vyx
 * clients read to show the user badge. Both features write a single status, so
 * turning one on no longer wipes the other.
 */
function desiredStatus(original: CustomStatus | null): CustomStatus {
    const rpc = wantsRpc();
    const marker = wantsMarker();

    if (!rpc && !marker) return original ?? EMPTY_STATUS;

    const base = rpc ? rpcText() : stripMarker(original?.text);
    const text = marker
        ? base.slice(0, MAX_STATUS_LENGTH - AUTO_MARKER.length) + AUTO_MARKER
        : base;

    return {
        text,
        emoji_id: rpc ? null : original?.emoji_id ?? null,
        emoji_name: rpc ? null : original?.emoji_name ?? null,
        expires_at_ms: "0"
    };
}

async function runSync() {
    await loadXcordRpc();

    const current = await getCurrentCustomStatus();

    // Anything we did not write ourselves is the user's own status, so remember it
    // before overwriting, and forget a marker left over from a previous session.
    const isOurs = rpcState.applied != null && current?.text === rpcState.applied;
    if (!isOurs) {
        rpcState.originalStatus = current && hasXcordMarker(current.text)
            ? { ...current, text: stripMarker(current.text) }
            : current;
    }

    const original = rpcState.originalStatus ?? null;
    const target = desiredStatus(original);

    if (!sameStatus(current, target)) await patchCustomStatus(target);

    const active = wantsRpc() || wantsMarker();
    rpcState = {
        applied: active ? target.text : undefined,
        originalStatus: active ? original : undefined,
        rpcActive: wantsRpc(),
        markerActive: wantsMarker(),
        lastText: wantsRpc() ? rpcText() : undefined
    };

    await set(RPC_STATE_KEY, rpcState);
    notifyRpcUpdate();
}

/**
 * Applies the RPC text and the user-badge marker. Safe to call repeatedly: calls made
 * while a sync is running are collapsed into one extra run.
 */
export function syncXcordStatus(): Promise<void> {
    if (syncing) {
        syncQueued = true;
        return syncing;
    }

    syncing = runSync()
        .catch(error => {
            logger.error("Statut Vyx non appliqué", error);
        })
        .finally(() => {
            syncing = null;
            if (syncQueued) {
                syncQueued = false;
                void syncXcordStatus();
            }
        });

    return syncing;
}

export function getXcordRpcStatus() {
    return {
        active: Boolean(rpcState.rpcActive),
        marked: Boolean(rpcState.markerActive),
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
        logger.error("Registre utilisateurs Vyx indisponible", error);
    }

    if (!registryLoaded) {
        registryLoaded = true;
        setInterval(() => void loadXcordUserRegistry(), USER_REGISTRY_REFRESH_MS);
    }
}

export function isXcordOwner(userId?: string) {
    return Boolean(userId) && userId === OWNER_USER_ID;
}

/**
 * A user runs Vyx when they are in the published registry, or when their custom
 * status carries the invisible marker Vyx writes for them. The marker is the only
 * text signal that is used: matching "Vyx" anywhere in an activity badged people
 * who merely played a game or typed the word.
 */
export function userHasXcord(userId?: string) {
    if (!userId) return false;
    if (userId === AuthenticationStore.getId()) return Settings.xcordStatusBadge === true;
    if (knownXcordUsers.has(userId)) return true;

    const activities = PresenceStore.getActivities(userId) ?? [];
    return activities.some(activity => hasXcordMarker(activity?.state) || hasXcordMarker(activity?.details));
}

const ownerBadge: ProfileBadge = {
    id: "xcord-owner",
    description: "Owner Vyx",
    name: "Owner Vyx",
    detail: "Propriétaire du projet Vyx.",
    infoLabel: "Vyx",
    rarity: BadgeRarity.MYTHIC,
    iconSrc: OWNER_ICON,
    largeIconSrc: OWNER_ICON,
    link: "https://github.com/morveuxfr/xcord",
    position: BadgePosition.START
};

const developerBadge: ProfileBadge = {
    id: "xcord-developer",
    description: "Développeur Vyx",
    name: "Développeur Vyx",
    detail: "Développeur du projet Vyx.",
    infoLabel: "Vyx",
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
                ? `Utilisateur Vyx · RPC : ${text}`
                : "Utilisateur Vyx",
            name: "Utilisateur Vyx",
            detail: "A installé Vyx sur ce compte.",
            infoLabel: "Vyx",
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
        info_label: badge.infoLabel ?? "Vyx",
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
