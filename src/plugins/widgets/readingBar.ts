/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./widgets.css";

import { FluxDispatcher } from "@webpack/common";

import { definePlugin } from "../types";

// The id Discord gives to its "new messages" line.
const DIVIDER_ID = "---new-messages-bar";

let bar: HTMLElement | undefined;
let frame = 0;
let later: ReturnType<typeof setTimeout> | undefined;

/** How much of the unread part is above the bottom of the screen, from 0 to 1. */
export function readShare(dividerTop: number, viewBottom: number, contentBottom: number) {
    const length = contentBottom - dividerTop;
    return length <= 0 ? 1 : Math.min(1, Math.max(0, (viewBottom - dividerTop) / length));
}

function scrollerOf(element: HTMLElement) {
    let parent = element.parentElement;
    while (parent && !(parent.scrollHeight > parent.clientHeight && /auto|scroll/.test(getComputedStyle(parent).overflowY))) parent = parent.parentElement;
    return parent;
}

function draw() {
    frame = 0;
    if (!bar) return;
    const divider = document.getElementById(DIVIDER_ID);
    const scroller = divider && scrollerOf(divider);
    bar.hidden = !scroller;
    if (!divider || !scroller) return;

    const view = scroller.getBoundingClientRect();
    const dividerTop = divider.getBoundingClientRect().top - view.top + scroller.scrollTop;
    const share = readShare(dividerTop, scroller.scrollTop + scroller.clientHeight, scroller.scrollHeight);
    Object.assign(bar.style, { top: `${view.top}px`, left: `${view.left}px`, width: `${view.width}px` });
    bar.style.setProperty("--read", String(share));
    bar.classList.toggle("xcord-reading-done", share > 0.995);
}

const schedule = () => { frame ||= requestAnimationFrame(draw); };

function onChannel() {
    schedule();
    clearTimeout(later);
    later = setTimeout(schedule, 700); // the messages arrive after the channel
}

export default definePlugin({
    name: "ReadingBar",
    title: "Barre de lecture",
    description: "Un trait fin en haut du salon montre où tu en es dans les messages non lus.",
    category: "widgets",
    enabledByDefault: true,

    start() {
        bar = document.createElement("div");
        bar.className = "xcord-reading";
        bar.hidden = true;
        bar.setAttribute("aria-hidden", "true");
        document.body.append(bar);
        document.addEventListener("scroll", schedule, { capture: true, passive: true });
        window.addEventListener("resize", schedule);
        FluxDispatcher.subscribe("CHANNEL_SELECT", onChannel);
        FluxDispatcher.subscribe("MESSAGE_CREATE", schedule);
        onChannel();
    },

    stop() {
        document.removeEventListener("scroll", schedule, true);
        window.removeEventListener("resize", schedule);
        FluxDispatcher.unsubscribe("CHANNEL_SELECT", onChannel);
        FluxDispatcher.unsubscribe("MESSAGE_CREATE", schedule);
        clearTimeout(later);
        cancelAnimationFrame(frame);
        frame = 0;
        bar?.remove();
        bar = undefined;
    }
});
