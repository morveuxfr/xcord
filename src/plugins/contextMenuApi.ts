/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { _usePatchContextMenu } from "@api/ContextMenu";
import { canonicalizeMatch } from "@utils/patches";
import { Menu } from "@webpack/common";

import { definePlugin } from "./types";

// Discord's names for its menu items, and ours. Some have several branches.
const menuItems: Record<string, string> = {
    radio: "MenuRadioItem",
    separator: "MenuSeparator",
    checkbox: "MenuCheckboxItem",
    groupstart: "MenuGroup",
    control: "MenuControlItem",
    compositecontrol: "MenuControlItem",
    item: "MenuItem",
    customitem: "MenuItem"
};

const plugin = {
    ...definePlugin({
        name: "ContextMenuAPI",
        title: "Menus xCord",
        description: "Relie les menus contextuels xCord aux menus de Discord.",
        category: "xcord",
        enabledByDefault: true,
        restartNeeded: true,

        patches: [
            {
                find: "navId:",
                all: true,
                noWarn: true,
                replacement: {
                    match: /navId:(?=.+?([,}].*?\)))/g,
                    replace: (match, rest) => {
                        // Skip destructuring statements; only add API arguments to menu creators.
                        if (rest.match(/}=.+/)) return match;
                        return `contextMenuAPIArguments:typeof arguments!=='undefined'?arguments:[],${match}`;
                    }
                }
            },
            {
                find: "Menu API only allows Items",
                replacement: [
                    {
                        match: /(?=let\{navId:)(?<=function \i\((\i)\).+?)/,
                        replace: "$1=$self.patchContextMenu($1);"
                    },
                    {
                        // Discord mangles its menu components: recover each one from the type it is turned into.
                        match: /(?<=(\(\i\.type===(\i\.\i)\).{0,50}?navigable:.+Menu API).+?)}$/s,
                        replace: (_, source) => {
                            const calls: string[] = [];
                            const componentRe = canonicalizeMatch(/\(\i\.type===(\i\.\i)\)/g);
                            const typeRe = /type:"(\w+)"/g;

                            let component: RegExpExecArray | null;
                            while ((component = componentRe.exec(source)) !== null) {
                                typeRe.lastIndex = componentRe.lastIndex;
                                const name = menuItems[typeRe.exec(source)?.[1] ?? ""];
                                if (name) calls.push(`$self.registerMenuItem("${name}",${component[1]})`);
                            }

                            return `${calls.join(";")};}`;
                        }
                    }
                ]
            }
        ]
    }),

    patchContextMenu: (props: any) => _usePatchContextMenu(props),

    registerMenuItem(name: string, component: any) {
        Object.defineProperty(component, "name", { value: name });
        (Menu as any)[name] = component;
    }
};

export default plugin;
