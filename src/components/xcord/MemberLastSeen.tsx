/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { formatMemberLastSeen, formatMemberLastSeenCompact, formatMemberLastSeenDate, isMemberOffline, MEMBER_LAST_SEEN_EVENT } from "@api/MemberLastSeen";
import { PresenceStore, React, useEffect, useState, useStateFromStores } from "@webpack/common";

export function MemberLastSeenLabel({ userId, compact = false }: { userId: string; compact?: boolean; }) {
    const status = useStateFromStores([PresenceStore], () => PresenceStore.getStatus(userId));
    const [, setTick] = useState(0);

    useEffect(() => {
        const interval = setInterval(() => setTick(tick => tick + 1), 30_000);
        const refresh = () => setTick(tick => tick + 1);
        window.addEventListener(MEMBER_LAST_SEEN_EVENT, refresh);

        return () => {
            clearInterval(interval);
            window.removeEventListener(MEMBER_LAST_SEEN_EVENT, refresh);
        };
    }, []);

    if (!isMemberOffline(status)) return null;

    const description = formatMemberLastSeen(userId, status);
    if (!description) return null;

    const shortLabel = formatMemberLastSeenCompact(userId, status);
    const exactDate = formatMemberLastSeenDate(userId, status);

    return (
        <span
            className={compact ? "xcord-member-last-seen xcord-member-last-seen-compact" : "xcord-member-last-seen"}
            title={exactDate ? `${description} · ${exactDate}` : description}
            aria-label={description}
        >
            {shortLabel}
        </span>
    );
}
