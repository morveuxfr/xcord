/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { formatMemberLastSeen, formatMemberLastSeenCompact, formatMemberLastSeenDate, isMemberOffline, MEMBER_LAST_SEEN_EVENT } from "@api/MemberLastSeen";
import { PresenceStore, React, Tooltip, useEffect, useState, useStateFromStores } from "@webpack/common";

const REFRESH_INTERVAL = 30_000;

function ClockIcon() {
    return (
        <svg width={10} height={10} viewBox="0 0 24 24" fill="none" aria-hidden="true" className="xcord-last-seen-icon">
            <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.4" />
            <path d="M12 7.2V12l3.2 2" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
    );
}

/**
 * Offline duration for a member. The visible text stays short enough for the member
 * list, and the tooltip spells out the full sentence plus the exact date.
 */
export function MemberLastSeenLabel({ userId, compact = false }: { userId: string; compact?: boolean; }) {
    const status = useStateFromStores([PresenceStore], () => PresenceStore.getStatus(userId));
    const [, setTick] = useState(0);

    useEffect(() => {
        const refresh = () => setTick(tick => tick + 1);
        const interval = setInterval(refresh, REFRESH_INTERVAL);
        window.addEventListener(MEMBER_LAST_SEEN_EVENT, refresh);

        return () => {
            clearInterval(interval);
            window.removeEventListener(MEMBER_LAST_SEEN_EVENT, refresh);
        };
    }, []);

    if (!isMemberOffline(status)) return null;

    // No short label means we never saw this member go offline: stay silent rather
    // than render an empty chip the user cannot interpret.
    const shortLabel = formatMemberLastSeenCompact(userId, status);
    if (!shortLabel) return null;

    const sentence = formatMemberLastSeen(userId, status) ?? shortLabel;
    const exactDate = formatMemberLastSeenDate(userId, status);

    return (
        <Tooltip text={exactDate ? `${sentence} (${exactDate})` : sentence}>
            {tooltipProps => (
                <span
                    {...tooltipProps}
                    className={compact ? "xcord-member-last-seen xcord-member-last-seen-compact" : "xcord-member-last-seen"}
                    aria-label={sentence}
                >
                    <ClockIcon />
                    {shortLabel}
                </span>
            )}
        </Tooltip>
    );
}
