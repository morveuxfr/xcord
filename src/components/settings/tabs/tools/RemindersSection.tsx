/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { formatWhen, jumpToMessage, removeReminders, rescheduleReminder, useReminders } from "@api/Reminders";
import { useSettings } from "@api/Settings";
import { Button } from "@components/Button";
import { Empty } from "@components/xcord/Screen";
import { Row, Rows, Section } from "@components/xcord/ui";
import { isPluginEnabled, setPluginEnabled } from "@plugins/index";
import { openTimePicker } from "@plugins/reminders";
import { React } from "@webpack/common";

export function RemindersSection() {
    useSettings(["plugins.*"]);
    const reminders = [...useReminders()].sort((a, b) => a.at - b.at);

    return (
        <Section title="Rappels" description="Clic droit sur un message, puis « Me le rappeler ». Il revient dans l'Inbox à l'heure choisie, si Discord est ouvert.">
            {!isPluginEnabled("Reminders") && (
                <div className="xc-notice">
                    Les rappels sont désactivés.
                    <Button size="small" onClick={() => setPluginEnabled("Reminders", true)}>Activer</Button>
                </div>
            )}
            {reminders.length
                ? (
                    <Rows>
                        {reminders.map(reminder => (
                            <Row
                                key={reminder.id}
                                title={<>{reminder.author}<span className="xc-badge">{reminder.fired ? "Dans l'Inbox" : formatWhen(reminder.at)}</span></>}
                                description={<span className="xc-clamp">{reminder.preview}</span>}
                            >
                                <Button size="small" variant="secondary" onClick={() => jumpToMessage(reminder)}>Voir</Button>
                                <Button size="small" variant="secondary" onClick={() => openTimePicker(at => void rescheduleReminder(reminder.id, at))}>Changer l'heure</Button>
                                <Button size="small" variant="dangerSecondary" onClick={() => void removeReminders([reminder.id])}>Supprimer</Button>
                            </Row>
                        ))}
                    </Rows>
                )
                : <Empty title="Aucun rappel">Les messages à revoir plus tard apparaîtront ici.</Empty>}
        </Section>
    );
}
