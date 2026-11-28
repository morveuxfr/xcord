/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { classes } from "@utils/misc";
import type { SVGProps } from "react";

export function XCordLogo({ width = 20, height = 20, className, ...props }: SVGProps<SVGSVGElement>) {
    return (
        <svg
            role="img"
            aria-label="xCord"
            width={width}
            height={height}
            viewBox="0 0 24 24"
            className={classes("xcord-logo-icon", className)}
            {...props}
        >
            <rect width="24" height="24" rx="5" fill="#000000" />
            <path fill="#ffffff" d="M5.8 4.8h3.6L12 8.7l2.6-3.9h3.6l-4.8 6.7 4.9 7.7h-3.6L12 14.3 8.7 19.1H5.1l4.9-7.7L5.8 4.8Z" />
            <path fill="#ffffff" d="M17.2 16.6h5v5l-5-5Z" />
        </svg>
    );
}
