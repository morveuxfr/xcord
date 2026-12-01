/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { classes } from "@utils/misc";
import type { SVGProps } from "react";

/**
 * xCord silhouette: a squircle with three rounded corners and one squared corner,
 * so the mark reads as a speech bubble without copying Discord's own shape.
 */
export const XCORD_PLATE_PATH = "M8 3h8a5 5 0 0 1 5 5v13H8a5 5 0 0 1-5-5V8a5 5 0 0 1 5-5Z";
export const XCORD_CROSS_PATH = "m8.9 8.9 6.2 6.2M15.1 8.9l-6.2 6.2";

/** Line icon that inherits the surrounding colour, for sidebars, headers and decorations. */
export function XCordLogo({ width = 20, height = 20, className, ...props }: SVGProps<SVGSVGElement>) {
    return (
        <svg
            role="img"
            aria-label="xCord"
            width={width}
            height={height}
            viewBox="0 0 24 24"
            fill="none"
            className={classes("xcord-logo-icon", className)}
            {...props}
        >
            <path
                d={XCORD_PLATE_PATH}
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
            />
            <path
                d={XCORD_CROSS_PATH}
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
            />
        </svg>
    );
}

/** Filled app mark, for hero cards, window chrome and anywhere the logo stands alone. */
export function XCordMark({ width = 24, height = 24, className, ...props }: SVGProps<SVGSVGElement>) {
    return (
        <svg
            role="img"
            aria-label="xCord"
            width={width}
            height={height}
            viewBox="0 0 24 24"
            fill="none"
            className={classes("xcord-logo-mark", className)}
            {...props}
        >
            <path d={XCORD_PLATE_PATH} fill="var(--xcord-ink, #000000)" />
            <path
                d={XCORD_CROSS_PATH}
                stroke="var(--xcord-paper, #ffffff)"
                strokeWidth="2.6"
                strokeLinecap="round"
            />
        </svg>
    );
}
