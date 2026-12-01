#!/usr/bin/node
/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// @ts-check

// Rasterises the xCord mark (see src/components/XCordLogo.tsx) into browser/icon.png.
// The mark is a rounded plate plus two capsules, so it is drawn analytically with
// anti-aliasing instead of pulling in a full SVG rasteriser.

import { writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";
import { deflateSync } from "zlib";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SIZE = 128;
const GRID = 24;

const PLATE = { x0: 3, y0: 3, x1: 21, y1: 21, radius: 5 };
const CROSS_RADIUS = 1.3;
/** @type {[number, number, number, number][]} */
const CROSS = [
    [8.9, 8.9, 15.1, 15.1],
    [15.1, 8.9, 8.9, 15.1]
];

/** Signed distance to the plate: three rounded corners, one squared corner. */
function plateDistance(x, y) {
    const { x0, y0, x1, y1, radius: r } = PLATE;

    if (x < x0 + r && y < y0 + r) return Math.hypot(x - (x0 + r), y - (y0 + r)) - r;
    if (x > x1 - r && y < y0 + r) return Math.hypot(x - (x1 - r), y - (y0 + r)) - r;
    if (x < x0 + r && y > y1 - r) return Math.hypot(x - (x0 + r), y - (y1 - r)) - r;

    return Math.max(x0 - x, x - x1, y0 - y, y - y1);
}

/** Signed distance to a round-capped segment. */
function segmentDistance(x, y, [ax, ay, bx, by], r) {
    const vx = bx - ax;
    const vy = by - ay;
    const wx = x - ax;
    const wy = y - ay;
    const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / (vx * vx + vy * vy)));

    return Math.hypot(wx - t * vx, wy - t * vy) - r;
}

function coverage(distance, pixel) {
    return Math.max(0, Math.min(1, 0.5 - distance / pixel));
}

function crc32(buffer) {
    let crc = 0xffffffff;
    for (const byte of buffer) {
        crc ^= byte;
        for (let bit = 0; bit < 8; bit++)
            crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
    return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const checksum = Buffer.alloc(4);
    checksum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, checksum]);
}

function encodePng(width, height, rgba) {
    const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header[8] = 8; // bit depth
    header[9] = 6; // truecolour with alpha
    header[10] = 0; // deflate
    header[11] = 0; // adaptive filtering
    header[12] = 0; // no interlace

    const stride = width * 4;
    const raw = Buffer.alloc((stride + 1) * height);
    for (let y = 0; y < height; y++) {
        raw[y * (stride + 1)] = 0; // filter: none
        rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
    }

    return Buffer.concat([
        signature,
        chunk("IHDR", header),
        chunk("IDAT", deflateSync(raw, { level: 9 })),
        chunk("IEND", Buffer.alloc(0))
    ]);
}

function render(size) {
    const pixel = GRID / size;
    const rgba = Buffer.alloc(size * size * 4);

    for (let py = 0; py < size; py++) {
        for (let px = 0; px < size; px++) {
            const x = (px + 0.5) * pixel;
            const y = (py + 0.5) * pixel;

            const plate = coverage(plateDistance(x, y), pixel);
            if (plate <= 0) continue;

            const cross = coverage(
                Math.min(...CROSS.map(segment => segmentDistance(x, y, segment, CROSS_RADIUS))),
                pixel
            ) * plate;

            // white cross composited over the black plate, both clipped to the plate
            const value = Math.round(255 * cross);
            const offset = (py * size + px) * 4;
            rgba[offset] = value;
            rgba[offset + 1] = value;
            rgba[offset + 2] = value;
            rgba[offset + 3] = Math.round(255 * plate);
        }
    }

    return encodePng(size, size, rgba);
}

/** @type {[string[], number][]} */
const OUTPUTS = [
    [["browser", "icon.png"], SIZE],
    [["assets", "logo.png"], 256]
];

for (const [segments, size] of OUTPUTS) {
    const out = join(ROOT, ...segments);
    writeFileSync(out, render(size));
    console.log(`[xCord] Icon written to ${out} (${size}x${size})`);
}
