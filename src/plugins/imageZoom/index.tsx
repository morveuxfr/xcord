/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import { Logger } from "@utils/Logger";
import { createRoot, React } from "@webpack/common";
import type { Root } from "react-dom/client";

import { pluginSettings } from "../index";
import { definePlugin } from "../types";
import { ELEMENT_ID, Magnifier } from "./Magnifier";

// Ported from Vencord's ImageZoom plugin (Aria).
let container: HTMLDivElement | null = null;
let root: Root | null = null;

function unmount() {
    root?.unmount();
    root = null;
}

const setState = (instance: any, state: object) => instance.setState((old: any) => ({ ...old, ...state }));

const plugin = {
    ...definePlugin({
        name: "ImageZoom",
        title: "Loupe",
        description: "Une loupe sur les images ouvertes : garde le clic gauche enfoncé, molette pour zoomer, Maj + molette pour la taille.",
        category: "interface",
        enabledByDefault: true,
        restartNeeded: true,
        settings: {
            zoom: { type: "number", label: "Zoom", default: 2, min: 1, max: 50 },
            size: { type: "number", label: "Taille de la loupe (px)", default: 250, min: 50, max: 1000 },
            zoomSpeed: { type: "number", label: "Vitesse de la molette", default: 0.5, min: 0.1, max: 5 },
            square: { type: "boolean", label: "Loupe carrée", default: false },
            invertScroll: { type: "boolean", label: "Molette vers le haut pour zoomer", default: true },
            saveZoomValues: { type: "boolean", label: "Retenir le dernier zoom", default: true }
        },
        patches: [
            {
                find: "disableArrowKeySeek:!0",
                replacement: [
                    { match: /useFullWidth:!0,shouldLink:/, replace: `id:"${ELEMENT_ID}",$&` },
                    {
                        match: /(?<=null!=(\i)\?.{0,20})\i,{children:\1/,
                        replace: "'div',{onClick:e=>e.stopPropagation(),children:$1"
                    }
                ]
            },
            {
                // Keep the viewer's buttons visible while zoomed
                find: '="FOCUS_SENSITIVE",',
                replacement: { match: /(?<=\[\i\.\i]:)\i&&!\i&&"PINNED"!==\i/, replace: "false" }
            },
            {
                find: ".handleImageLoad)",
                replacement: [
                    { match: /placeholderVersion:\i,(?=.{0,50}children:)/, replace: "...$self.makeProps(this),$&" },
                    { match: /componentDidMount\(\){/, replace: "$&$self.renderMagnifier(this);" },
                    { match: /componentWillUnmount\(\){/, replace: "$&$self.unmountMagnifier(this);" },
                    { match: /componentDidUpdate\(\i\){/, replace: "$&$self.updateMagnifier(this);" }
                ]
            }
        ],

        start() {
            container = document.createElement("div");
            document.body.appendChild(container);
        },

        stop() {
            unmount();
            container?.remove();
            container = null;
        }
    }),

    makeProps(instance: any) {
        // Only the opened image: leave every other image in Discord untouched.
        if (instance.props.id !== ELEMENT_ID) return {};

        return {
            onMouseOver: () => setState(instance, { mouseOver: true }),
            onMouseOut: () => setState(instance, { mouseOver: false }),
            onMouseDown: (e: React.MouseEvent) => e.button === 0 && setState(instance, { mouseDown: true }),
            onMouseUp: () => setState(instance, { mouseDown: false }),
            id: ELEMENT_ID
        };
    },

    renderMagnifier(instance: any) {
        if (instance.props.id !== ELEMENT_ID || root || !container) return;

        try {
            const { size, zoom } = pluginSettings("ImageZoom");
            root = createRoot(container);
            root.render(<Magnifier size={size} zoom={zoom} instance={instance} />);
        } catch (error) {
            new Logger("ImageZoom").error("La loupe n'a pas pu s'afficher", error);
        }
    },

    updateMagnifier(instance: any) {
        if (instance.props.id !== ELEMENT_ID) return;
        unmount();
        plugin.renderMagnifier(instance);
    },

    unmountMagnifier(instance: any) {
        if (instance.props.id === ELEMENT_ID) unmount();
    }
};

export default plugin;
