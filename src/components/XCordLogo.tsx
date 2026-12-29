/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { classes } from "@utils/misc";
import type { SVGProps } from "react";

/** The Vyx mark, in a 100 x 100 box: the V on top, its left leg makes the y, its right leg completes the X. */
const MARK_PATHS: [path: string, opacity: number][] = [
    ["M9.91,17.31Q8,15 11,15L31,15Q34,15 35.91,17.31L48.09,32Q50,34.31 51.91,32L64.09,17.31Q66,15 69,15L89,15Q92,15 90.09,17.31L51.91,63.38Q50,65.69 48.09,63.38Z", 1],
    ["M31.59,56.53Q33.5,54.22 35.41,56.53L44.59,67.6Q46.5,69.91 44.59,72.22L35.91,82.69Q34,85 31,85L11,85Q8,85 9.91,82.69Z", 0.68],
    ["M90.09,82.69Q92,85 89,85L69,85Q66,85 64.09,82.69L55.41,72.22Q53.5,69.91 55.41,67.6L64.59,56.53Q66.5,54.22 68.41,56.53Z", 0.4]
];

/** Three rounded corners and one squared corner: a speech bubble. */
const PLATE_PATH = "M27 0H73A27 27 0 0 1 100 27V100H27A27 27 0 0 1 0 73V27A27 27 0 0 1 27 0Z";

const markPaths = (fill: string) => MARK_PATHS.map(([d, opacity]) => <path key={d} d={d} fill={fill} fillOpacity={opacity} />);

/** The mark alone, which inherits the surrounding colour, for sidebars, headers and decorations. */
export function XCordLogo({ width = 20, height = 20, className, ...props }: SVGProps<SVGSVGElement>) {
    return (
        <svg
            role="img"
            aria-label="Vyx"
            width={width}
            height={height}
            viewBox="0 0 100 100"
            fill="none"
            className={classes("xcord-logo-icon", className)}
            {...props}
        >
            {markPaths("currentColor")}
        </svg>
    );
}

/** Filled app mark, for hero cards, window chrome and anywhere the logo stands alone. */
export function XCordMark({ width = 24, height = 24, className, ...props }: SVGProps<SVGSVGElement>) {
    return (
        <svg
            role="img"
            aria-label="Vyx"
            width={width}
            height={height}
            viewBox="0 0 100 100"
            fill="none"
            className={classes("xcord-logo-mark", className)}
            {...props}
        >
            <path d={PLATE_PATH} fill="var(--xcord-ink, #000000)" />
            <g transform="translate(17 17) scale(.66)">{markPaths("var(--xcord-paper, #ffffff)")}</g>
        </svg>
    );
}
