/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./ui.css";

import { Switch } from "@components/Switch";
import { classes } from "@utils/misc";
import { React, SettingsRouter } from "@webpack/common";
import type { ComponentType, PropsWithChildren, ReactNode } from "react";

export type XcordPage = "main" | "plugins" | "themes" | "tools" | "backup" | "update";

export function openXcordPage(page: XcordPage) {
    SettingsRouter.openUserSettings(`vencord_${page}_panel`);
}

/** Ignores case and accents, for searches. */
export const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

interface SectionProps {
    title: string;
    description?: ReactNode;
    /** Shown on the right of the title. */
    actions?: ReactNode;
}

export function Section({ title, description, actions, children }: PropsWithChildren<SectionProps>) {
    return (
        <section className="xc-section">
            <div className="xc-section-head">
                <div>
                    <h3>{title}</h3>
                    {description && <p>{description}</p>}
                </div>
                {actions && <div className="xc-actions">{actions}</div>}
            </div>
            {children}
        </section>
    );
}

/** One card, with a line between its rows. */
export function Rows({ children }: PropsWithChildren) {
    return <div className="xc-rows">{children}</div>;
}

interface RowProps {
    title: ReactNode;
    description?: ReactNode;
    /** Spans the whole row, under the text. */
    below?: ReactNode;
}

function RowText({ title, description }: RowProps) {
    return (
        <span className="xc-row-text">
            <strong>{title}</strong>
            {description && <span>{description}</span>}
        </span>
    );
}

export function Row({ title, description, below, children }: PropsWithChildren<RowProps>) {
    return (
        <div className="xc-row">
            <RowText title={title} description={description} />
            {children && <div className="xc-actions">{children}</div>}
            {below && <div className="xc-row-below">{below}</div>}
        </div>
    );
}

export function SwitchRow({ title, description, below, value, onChange }: RowProps & { value: boolean; onChange(value: boolean): void; }) {
    return (
        <div className="xc-row">
            <label className="xc-row-label">
                <RowText title={title} description={description} />
                <Switch checked={value} onChange={onChange} />
            </label>
            {below && <div className="xc-row-below">{below}</div>}
        </div>
    );
}

interface SegmentedProps<T extends string> {
    label: string;
    options: Array<{ id: T; label: string; count?: number; }>;
    value: NoInfer<T>;
    onChange(value: NoInfer<T>): void;
}

export function Segmented<T extends string>({ label, options, value, onChange }: SegmentedProps<T>) {
    return (
        <div className="xc-segmented" role="group" aria-label={label}>
            {options.map(option => (
                <button key={option.id} type="button" aria-pressed={value === option.id} onClick={() => onChange(option.id)}>
                    {option.label}
                    {option.count != null && <span>{option.count}</span>}
                </button>
            ))}
        </div>
    );
}

interface TileProps {
    Icon: ComponentType<{ width?: number; height?: number; }>;
    label: string;
    /** A figure or a status, above the label. */
    value?: ReactNode;
    tone?: "critical";
    onClick(): void;
}

export function Tile({ Icon, label, value, tone, onClick }: TileProps) {
    return (
        <button type="button" className={classes("xc-tile", value != null && "xc-tile-stat")} data-tone={tone} onClick={onClick}>
            <Icon width={20} height={20} />
            <span>
                {value != null && <strong>{value}</strong>}
                {label}
            </span>
        </button>
    );
}
