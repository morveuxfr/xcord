/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import { addContextMenuPatch, findGroupChildrenByChildId, type NavContextMenuPatchCallback } from "@api/ContextMenu";
import ErrorBoundary from "@components/ErrorBoundary";
import { classes } from "@utils/misc";
import type { Channel } from "@vencord/discord-types";
import { findCssClassesLazy } from "@webpack";
import { Clickable, ContextMenuApi, FluxDispatcher, Menu, React } from "@webpack/common";

import { definePlugin } from "../types";
import { openCategoryModal } from "./CategoryModal";
import { canMove, categories, type Category, categoryLen, getAllUncollapsedChannels, getChannels, getSections, init, isCustomOrder, isPinned, move, pin, removeCategory, toggleCategory, unpin, usePinnedDms } from "./data";

// Ported from Vencord's PinDMs plugin (Ven, Aria).
const headerClasses = findCssClassesLazy("privateChannelsHeaderContainer", "headerText");
const DEFAULT_CHUNK_SIZE = 256;

let instance: any;
let sections: number[] | null = null;

const isCategoryIndex = (section: number) => !!sections && section > 0 && section < sections.length - 1;

function isChannelIndex(section: number, row: number) {
    const category = categories[section - 1];
    return isCategoryIndex(section) && !!category && (category.channels.length === 0 || !!category.channels[row]);
}

function isChannelHidden(section: number, row: number) {
    if (!instance || !isChannelIndex(section, row)) return false;

    const category = categories[section - 1];
    return !!category.collapsed && instance.props.selectedChannelId !== getChannels(category)[row];
}

function PinMenu(channelId: string) {
    const category = categories.find(c => c.channels.includes(channelId));

    if (!category) {
        return (
            <Menu.MenuItem id="xcord-pin-dm" label="Épingler le MP">
                {categories.map(c => (
                    <Menu.MenuItem key={c.id} id={`xcord-pin-${c.id}`} label={c.name} action={() => pin(channelId, c)} />
                ))}
                <Menu.MenuItem
                    id="xcord-pin-new"
                    label="Nouvelle catégorie"
                    color="brand"
                    action={() => openCategoryModal({
                        id: crypto.randomUUID(),
                        name: `Épinglés ${categoryLen() + 1}`,
                        color: "#99aab5",
                        channels: [channelId]
                    }, true)}
                />
            </Menu.MenuItem>
        );
    }

    const index = category.channels.indexOf(channelId);
    return (
        <Menu.MenuItem id="xcord-pin-dm" label="MP épinglé">
            {isCustomOrder() && canMove(category.channels, index, -1) && (
                <Menu.MenuItem id="xcord-pin-up" label="Monter" action={() => move(category.channels, index, -1)} />
            )}
            {isCustomOrder() && canMove(category.channels, index, 1) && (
                <Menu.MenuItem id="xcord-pin-down" label="Descendre" action={() => move(category.channels, index, 1)} />
            )}
            <Menu.MenuItem id="xcord-unpin-dm" label="Désépingler" color="danger" action={() => unpin(channelId)} />
        </Menu.MenuItem>
    );
}

const groupPatch: NavContextMenuPatchCallback = (children, props) => {
    if (props?.channel) findGroupChildrenByChildId("leave-channel", children)?.unshift(PinMenu(props.channel.id));
};

const userPatch: NavContextMenuPatchCallback = (children, props) => {
    const group = props?.channel && findGroupChildrenByChildId("close-dm", children);
    if (group) group.splice(group.findIndex(c => c?.props?.id === "close-dm"), 0, PinMenu(props.channel.id));
};

function openCategoryMenu(event: React.MouseEvent, category: Category) {
    const index = categories.indexOf(category);

    ContextMenuApi.openContextMenu(event, () => (
        <Menu.Menu
            navId="xcord-pindms-category"
            onClose={() => FluxDispatcher.dispatch({ type: "CONTEXT_MENU_CLOSE" })}
            aria-label="Catégorie de MP"
        >
            <Menu.MenuItem id="xcord-category-edit" label="Modifier" action={() => openCategoryModal({ ...category })} />
            {canMove(categories, index, -1) && <Menu.MenuItem id="xcord-category-up" label="Monter" action={() => move(categories, index, -1)} />}
            {canMove(categories, index, 1) && <Menu.MenuItem id="xcord-category-down" label="Descendre" action={() => move(categories, index, 1)} />}
            <Menu.MenuItem id="xcord-category-delete" label="Supprimer la catégorie" color="danger" action={() => removeCategory(category.id)} />
        </Menu.Menu>
    ));
}

const CategoryHeader = ErrorBoundary.wrap(({ section }: { section: number; }) => {
    const category = categories[section - 1];
    if (!category) return null;

    return (
        <Clickable
            aria-expanded={!category.collapsed}
            onClick={() => toggleCategory(category)}
            onContextMenu={(event: React.MouseEvent) => openCategoryMenu(event, category)}
        >
            <h2
                className={classes(headerClasses.privateChannelsHeaderContainer, "xcord-pindms-header", category.collapsed && "xcord-pindms-collapsed")}
                style={{ color: category.color }}
            >
                <span className={headerClasses.headerText}>{category.name}</span>
                <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24">
                    <path fill="currentColor" d="M9.3 5.3a1 1 0 0 0 0 1.4l5.29 5.3-5.3 5.3a1 1 0 1 0 1.42 1.4l6-6a1 1 0 0 0 0-1.4l-6-6a1 1 0 0 0-1.42 0Z" />
                </svg>
            </h2>
        </Clickable>
    );
}, { noop: true });

const plugin = {
    ...definePlugin({
        name: "PinDMs",
        title: "MP épinglés",
        description: "Épingle tes MP en haut de la liste et range-les par catégories. Clic droit sur un MP pour commencer.",
        category: "interface",
        enabledByDefault: true,
        restartNeeded: true,
        settings: {
            pinOrder: {
                type: "select",
                label: "Ordre des MP épinglés",
                default: "recent",
                options: [
                    { label: "Dernier message d'abord", value: "recent" },
                    { label: "Mon ordre (clic droit pour déplacer)", value: "custom" }
                ]
            }
        },
        patches: [
            {
                find: '"dm-quick-launcher"===',
                // All or nothing: half of these patches would break the DM list.
                group: true,
                replacement: [
                    {
                        match: /(?<=channels:\i,)privateChannelIds:(\i)(?=,listRef:)/,
                        replace: "privateChannelIds:$1.filter(c=>!$self.isPinned(c))"
                    },
                    {
                        match: /(?<=renderRow:this\.renderRow,)sections:\[.+?1\)]/,
                        replace: "...$self.makeProps(this,{$&})"
                    },
                    {
                        match: /renderRow(?:",|=)(\i)=>{(?<=renderDM(?:",|=).+?(\i\.\i),\{channel:.+?)/,
                        replace: "$&if($self.isChannelIndex($1.section, $1.row))return $self.renderChannel($1.section,$1.row,$2);"
                    },
                    {
                        match: /renderSection(?:",|=)(\i)=>{/,
                        replace: "$&if($self.isCategoryIndex($1.section))return $self.renderCategory($1.section);"
                    },
                    {
                        match: /(\.startsWith\("section-divider"\).+?return 1===)(\i)/,
                        replace: "$1($2-$self.categoryLen())"
                    },
                    {
                        match: /getRowHeight(?:",|=)\((\i),(\i)\)=>{/,
                        replace: "$&if($self.isChannelHidden($1,$2))return 0;"
                    },
                    {
                        match: /(?<=scrollTo\(\{to:\i\}\):\(\i\+=)(\d+)\*\(.+?(?=,)/,
                        replace: "$self.getScrollOffset(arguments[0],$1,this?.props?.padding,this?.state?.preRenderedChildren,$&)"
                    },
                    {
                        match: /(scrollToChannel\(\i\){.{1,300})(this\.props\.privateChannelIds)/,
                        replace: "$1[...$2,...$self.getAllUncollapsedChannels()]"
                    }
                ]
            },
            {
                find: ".FRIENDS},\"friends\"",
                replacement: { match: /let{showLibrary:\i,/, replace: "$self.usePinnedDms();$&" }
            },
            // Alt + up/down
            {
                find: ".APPLICATION_STORE&&",
                replacement: {
                    match: /(?<=\i=__OVERLAY__\?\i:\[\.\.\.\i\(\),\.\.\.)\i/,
                    replace: "$self.getAllUncollapsedChannels().concat($&.filter(c=>!$self.isPinned(c)))"
                }
            },
            // Alt + shift + up/down
            {
                find: "=()=>!1,ensureChatIsVisible:",
                replacement: {
                    match: /(?<=\i===\i\.ME\?)\i\.\i\.getPrivateChannelIds\(\)/,
                    replace: "$self.getAllUncollapsedChannels().concat($&.filter(c=>!$self.isPinned(c)))"
                }
            }
        ],

        start() {
            init();
            FluxDispatcher.subscribe("CONNECTION_OPEN", init);
            addContextMenuPatch("gdm-context", groupPatch);
            addContextMenuPatch("user-context", userPatch);
        }
    }),

    usePinnedDms,
    isPinned,
    categoryLen,
    getAllUncollapsedChannels,
    isCategoryIndex,
    isChannelIndex,
    isChannelHidden,

    makeProps(newInstance: any, { sections: original }: { sections: number[]; }) {
        instance = newInstance;
        sections = original;

        const pinned = getSections();
        sections.splice(1, 0, ...pinned);

        // Everything is pinned: do not show an empty "direct messages" header.
        if (instance.props.privateChannelIds.length === 0) sections[sections.length - 1] = 0;

        // Rendered height, with a margin so rows only unmount once off screen.
        const height = pinned.length * 40 + pinned.reduce((sum, rows) => sum + rows * 44, 0) + DEFAULT_CHUNK_SIZE;
        return { sections, chunkSize: height * 1.5 };
    },

    getScrollOffset(channelId: string, rowHeight: number, padding: number, preRenderedChildren: number, originalOffset: number) {
        const pinned = getAllUncollapsedChannels();
        if (!isPinned(channelId)) return (rowHeight + padding) * 2 + rowHeight * pinned.length + originalOffset;

        return rowHeight * (pinned.indexOf(channelId) + preRenderedChildren) + padding;
    },

    renderCategory: (section: number) => <CategoryHeader section={section} />,

    renderChannel(section: number, row: number, ChannelComponent: React.ComponentType<React.PropsWithChildren<{ channel: Channel; selected: boolean; }>>) {
        const category = categories[section - 1];
        const channel = category && instance.props.channels[getChannels(category)[row]];
        if (!channel || isChannelHidden(section, row)) return null;

        return (
            <ErrorBoundary noop key={channel.id}>
                <ChannelComponent channel={channel} selected={instance.props.selectedChannelId === channel.id}>
                    {channel.id}
                </ChannelComponent>
            </ErrorBoundary>
        );
    }
};

export default plugin;
