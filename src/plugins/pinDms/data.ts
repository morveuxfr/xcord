/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { useForceUpdater } from "@utils/react";
import { PrivateChannelSortStore, UserStore } from "@webpack/common";

import { pluginSettings } from "../index";

export interface Category {
    id: string;
    name: string;
    /** #rrggbb */
    color: string;
    channels: string[];
    collapsed?: boolean;
}

let forceUpdateDms: (() => void) | undefined;
export let categories: Category[] = [];

export function init() {
    const userId = UserStore.getCurrentUser()?.id;
    if (!userId) return;

    const settings = pluginSettings("PinDMs");
    settings.categories ??= {};
    categories = settings.categories[userId] ??= [];
    // Read it back: the stored copy is the one that saves its changes.
    categories = settings.categories[userId];
    forceUpdateDms?.();
}

export function usePinnedDms() {
    forceUpdateDms = useForceUpdater();
}

export const isCustomOrder = () => pluginSettings("PinDMs").pinOrder === "custom";
export const getCategory = (id: string) => categories.find(c => c.id === id);
export const isPinned = (channelId: string) => categories.some(c => c.channels.includes(channelId));
export const categoryLen = () => categories.length;
// An empty category still takes one (empty) row.
export const getSections = () => categories.map(c => c.channels.length || 1);

export function getChannels(category: Category) {
    if (isCustomOrder()) return category.channels;
    return PrivateChannelSortStore.getPrivateChannelIds().filter(id => category.channels.includes(id));
}

export const getAllUncollapsedChannels = () => categories.filter(c => !c.collapsed).flatMap(getChannels);

export function saveCategory(category: Category) {
    const existing = getCategory(category.id);
    if (existing) Object.assign(existing, category);
    else categories.push(category);
    forceUpdateDms?.();
}

export function removeCategory(id: string) {
    const index = categories.findIndex(c => c.id === id);
    if (index !== -1) categories.splice(index, 1);
    forceUpdateDms?.();
}

export function toggleCategory(category: Category) {
    category.collapsed = !category.collapsed;
    forceUpdateDms?.();
}

export function pin(channelId: string, category: Category) {
    if (!isPinned(channelId)) category.channels.push(channelId);
    forceUpdateDms?.();
}

export function unpin(channelId: string) {
    const category = categories.find(c => c.channels.includes(channelId));
    if (category) category.channels = category.channels.filter(id => id !== channelId);
    forceUpdateDms?.();
}

export function canMove(list: any[], index: number, direction: -1 | 1) {
    return index !== -1 && index + direction >= 0 && index + direction < list.length;
}

export function move(list: any[], index: number, direction: -1 | 1) {
    if (!canMove(list, index, direction)) return;
    const [item] = list.splice(index, 1);
    list.splice(index + direction, 0, item);
    forceUpdateDms?.();
}
