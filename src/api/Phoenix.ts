/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { isPhoenix } from "@utils/native";
import { useEffect, useState } from "@webpack/common";

export interface PhoenixState {
    onTop: boolean;
    mini: boolean;
    autostart: boolean;
}

/** Each one switches the option, and Phoenix answers with the new state. */
export function askPhoenix(action: "top" | "mini" | "autostart" | "state") {
    if (isPhoenix) (window as any).ipc.postMessage(`xcord:${action}`);
}

export function usePhoenixState() {
    const [state, setState] = useState<PhoenixState | null>(null);

    useEffect(() => {
        const update = (event: Event) => setState((event as CustomEvent<PhoenixState>).detail);
        window.addEventListener("xcord-phoenix-state", update);
        askPhoenix("state");
        return () => window.removeEventListener("xcord-phoenix-state", update);
    }, []);

    return state;
}
