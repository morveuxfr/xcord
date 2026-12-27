/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./spotifyPlayer.css";

import { addAccountCard, type CardState, removeAccountCard } from "@api/AccountPanel";
import ErrorBoundary from "@components/ErrorBoundary";
import type { SpotifyTrack } from "@vencord/discord-types";
import { FluxDispatcher, React, showToast, SpotifyStore, useEffect, useRef, useState } from "@webpack/common";

import { pluginSettings } from "./index";
import { definePlugin } from "./types";
import { clampSpot, mount } from "./widgets/shared";

const NAME = "SpotifyPlayer";

interface PlayerState {
    track: SpotifyTrack | null;
    isPlaying: boolean;
    /** Position in ms at the time `at`. */
    position: number;
    at: number;
}

interface PlayerStatePayload {
    track?: SpotifyTrack | null;
    isPlaying?: boolean;
    position?: number;
}

let state: PlayerState = { track: null, isPlaying: false, position: 0, at: Date.now() };
const listeners = new Set<() => void>();

function setState(next: Partial<PlayerState>) {
    state = { ...state, ...next };
    listeners.forEach(l => l());
}

function onPlayerState(payload: PlayerStatePayload) {
    setState({
        track: payload.track ?? null,
        isPlaying: !!payload.isPlaying,
        position: payload.position ?? 0,
        at: Date.now()
    });
}

function usePlayer() {
    const [, rerender] = useState(0);
    useEffect(() => {
        const listener = () => rerender(n => n + 1);
        listeners.add(listener);
        return () => void listeners.delete(listener);
    }, []);
    return state;
}

function currentPosition(s: PlayerState) {
    const pos = s.isPlaying ? s.position + Date.now() - s.at : s.position;
    return Math.min(pos, s.track?.duration ?? pos);
}

function formatTime(ms: number) {
    const total = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

// Controls go straight to Spotify's Web API with the token Discord already holds.
// Spotify only allows this for Premium accounts.
export async function spotify(method: "PUT" | "POST", path: string, query: Record<string, string> = {}, body?: object) {
    const active = SpotifyStore.getActiveSocketAndDevice();
    if (!active) {
        showToast({ text: "Aucun appareil Spotify actif", variant: "critical" });
        return false;
    }

    const params = new URLSearchParams({ device_id: active.device.id, ...query });
    const res = await fetch(`https://api.spotify.com/v1/me/player/${path}?${params}`, {
        method,
        headers: { Authorization: `Bearer ${active.socket.accessToken}` },
        body: body && JSON.stringify(body)
    }).catch(() => null);

    if (res?.ok) return true;
    showToast({
        text: res?.status === 403 ? "Spotify Premium est nécessaire pour contrôler la lecture" : "Spotify n'a pas répondu",
        variant: "critical"
    });
    return false;
}

async function togglePlay() {
    const pos = currentPosition(state);
    if (await spotify("PUT", state.isPlaying ? "pause" : "play"))
        setState({ isPlaying: !state.isPlaying, position: pos, at: Date.now() });
}

async function seek(ms: number) {
    if (await spotify("PUT", "seek", { position_ms: String(Math.round(ms)) }))
        setState({ position: ms, at: Date.now() });
}

export function toggleSpotify() {
    if (state.track) void togglePlay();
    else showToast({ text: "Aucune musique en cours sur Spotify", variant: "critical" });
}

interface LyricLine {
    at: number;
    text: string;
}

/** LRC format: one or more [mm:ss.xx] stamps, then the line. */
function parseLrc(lrc: string): LyricLine[] {
    return lrc.split("\n").flatMap(line => {
        const text = line.replace(/\[[^\]]*\]/g, "").trim();
        return [...line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)].map(([, min, sec]) => ({ at: (Number(min) * 60 + Number(sec)) * 1000, text }));
    }).sort((a, b) => a.at - b.at);
}

const lyricsCache = new Map<string, Promise<LyricLine[]>>();

async function fetchLyrics(track: SpotifyTrack): Promise<LyricLine[]> {
    const query = new URLSearchParams({ track_name: track.name, artist_name: track.artists?.[0]?.name ?? "" });
    const res = await fetch(`https://lrclib.net/api/search?${query}`);
    if (!res.ok) throw new Error(`LRCLIB ${res.status}`);

    const found: Array<{ duration: number; syncedLyrics?: string | null; }> = await res.json();
    // Another version of the song (live, remix) would be out of step.
    const gap = (entry: { duration: number; }) => Math.abs(entry.duration * 1000 - track.duration);
    const best = found.filter(entry => entry.syncedLyrics && gap(entry) < 4000).sort((x, y) => gap(x) - gap(y))[0];
    return best ? parseLrc(best.syncedLyrics!) : [];
}

function getLyrics(track: SpotifyTrack) {
    const key = track.id ?? `${track.name}|${track.duration}`;
    let lyrics = lyricsCache.get(key);
    if (!lyrics) {
        lyrics = fetchLyrics(track);
        lyrics.catch(() => lyricsCache.delete(key));
        lyricsCache.set(key, lyrics);
    }
    return lyrics;
}

export const Icon = ({ d, size = 20 }: { d: string; size?: number; }) => (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true"><path d={d} /></svg>
);
const PLAY = "M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14Z";
const PAUSE = "M7 4h3.5v16H7zM13.5 4H17v16h-3.5z";
const NEXT = "M5 5.5v13a1 1 0 0 0 1.55.83L15 13.7v4.8h2.5v-13H15v4.8L6.55 4.67A1 1 0 0 0 5 5.5Z";
const PREV = "M19 5.5v13a1 1 0 0 1-1.55.83L9 13.7v4.8H6.5v-13H9v4.8l8.45-5.63A1 1 0 0 1 19 5.5Z";
const DOWN = "M6.7 8.3 12 13.6l5.3-5.3 1.4 1.4-6.7 6.7-6.7-6.7z";
const UP = "M17.3 15.7 12 10.4l-5.3 5.3-1.4-1.4L12 7.6l6.7 6.7z";
const LYRICS = "M4 5h16v2H4zM4 11h16v2H4zM4 17h10v2H4z";
const DETACH = "M14 3h7v7h-2V6.4l-8.3 8.3-1.4-1.4L17.6 5H14V3ZM5 5h5v2H5v12h12v-5h2v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z";
const DOCK = "M4 4h16v16H4V4Zm2 2v7h12V6H6Z";
const VOLUME = "M12 3a1 1 0 0 0-1.7-.7L5.6 7H3a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h2.6l4.7 4.7A1 1 0 0 0 12 21V3Zm3.1 5.5a1 1 0 0 1 1.4 0 5 5 0 0 1 0 7 1 1 0 1 1-1.4-1.4 3 3 0 0 0 0-4.2 1 1 0 0 1 0-1.4Z";
export const SPOTIFY = "M12 0a12 12 0 1 0 0 24 12 12 0 0 0 0-24Zm5.5 17.3a.75.75 0 0 1-1.03.25c-2.82-1.72-6.37-2.11-10.55-1.16a.75.75 0 1 1-.33-1.46c4.57-1.04 8.5-.59 11.66 1.34.36.22.47.69.25 1.03Zm1.47-3.27a.94.94 0 0 1-1.29.31c-3.23-1.98-8.15-2.56-11.97-1.4a.94.94 0 1 1-.54-1.79c4.36-1.32 9.78-.68 13.49 1.6.44.27.58.84.31 1.28Zm.13-3.4C15.24 8.33 8.86 8.12 5.17 9.24a1.12 1.12 0 1 1-.65-2.15c4.24-1.29 11.28-1.04 15.73 1.6a1.12 1.12 0 0 1-1.15 1.94Z";

function Btn({ d, label, onClick, className = "", size, ...rest }: { d: string; label: string; onClick(): void; className?: string; size?: number; "aria-pressed"?: boolean; }) {
    return (
        <button type="button" className={`xcord-sp-btn ${className}`} aria-label={label} title={label} onClick={onClick} {...rest}>
            <Icon d={d} size={size} />
        </button>
    );
}

function Lyrics({ track, position }: { track: SpotifyTrack; position: number; }) {
    const [lines, setLines] = useState<LyricLine[] | "loading" | "error">("loading");
    const box = useRef<HTMLDivElement>(null);

    useEffect(() => {
        let current = true;
        setLines("loading");
        getLyrics(track).then(found => current && setLines(found), () => current && setLines("error"));
        return () => { current = false; };
    }, [track.id]);

    const active = Array.isArray(lines) ? lines.findLastIndex(line => line.at <= position) : -1;

    useEffect(() => {
        const el = box.current;
        const line = el?.children[active] as HTMLElement | undefined;
        if (!el || !line) return;
        const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
        el.scrollTo({ top: line.offsetTop - (el.clientHeight - line.offsetHeight) / 2, behavior: calm ? "auto" : "smooth" });
    }, [active, lines]);

    if (!Array.isArray(lines) || !lines.length) {
        return (
            <div className="xcord-sp-lyrics xcord-sp-lyrics-none">
                {lines === "loading" ? "Recherche des paroles…" : lines === "error" ? "Le site des paroles ne répond pas." : "Pas de paroles pour ce titre."}
            </div>
        );
    }

    return (
        <div className="xcord-sp-lyrics" ref={box}>
            {lines.map((line, i) => (
                <button key={i} type="button" aria-current={i === active || undefined} onClick={() => void seek(line.at)}>
                    {line.text || "♪"}
                </button>
            ))}
        </div>
    );
}

function Volume() {
    const device = SpotifyStore.getActiveSocketAndDevice()?.device;
    const [volume, setVolume] = useState(device?.volume_percent ?? 100);
    if (!device?.supports_volume) return null;

    const commit = () => void spotify("PUT", "volume", { volume_percent: String(volume) });
    return (
        <label className="xcord-sp-volume">
            <Icon d={VOLUME} size={18} />
            <input
                type="range"
                className="xcord-sp-slider"
                aria-label="Volume de Spotify"
                min={0}
                max={100}
                value={volume}
                style={{ "--xcord-sp-progress": `${volume}%` } as React.CSSProperties}
                onChange={e => setVolume(Number(e.currentTarget.value))}
                onPointerUp={commit}
                onKeyUp={commit}
            />
        </label>
    );
}

interface PlayerSettings {
    expanded: boolean;
    lyrics: boolean;
    floating: boolean;
    /** Distance of the floating player from the right and bottom edges. */
    x?: number;
    y?: number;
}

const playerSettings = () => pluginSettings<PlayerSettings>(NAME);

function Player({ floating = false }: { floating?: boolean; }) {
    const s = usePlayer();
    const settings = playerSettings();
    const { lyrics } = settings;
    const expanded = floating || settings.expanded;
    const [dragging, setDragging] = useState<number | null>(null);
    const [, tick] = useState(0);

    // Only tick while something on screen moves.
    useEffect(() => {
        if (!s.isPlaying) return;
        const id = setInterval(() => tick(n => n + 1), expanded && lyrics ? 250 : 1000);
        return () => clearInterval(id);
    }, [expanded, lyrics, s.isPlaying]);

    if (!s.track) return null;

    const { track } = s;
    const cover = track.album?.image?.url;
    const artists = track.artists?.map(a => a.name).join(", ") ?? "";
    const pos = dragging ?? currentPosition(s);
    const set = (key: "expanded" | "lyrics" | "floating", value: boolean) => {
        settings[key] = value;
        listeners.forEach(l => l());
    };
    const commitSeek = () => {
        if (dragging == null) return;
        void seek(dragging).finally(() => setDragging(null));
    };
    const play = <Btn d={s.isPlaying ? PAUSE : PLAY} label={s.isPlaying ? "Pause" : "Lecture"} className="xcord-sp-play" size={18} onClick={() => void togglePlay()} />;

    return (
        <section
            className={`xcord-sp${expanded ? " xcord-sp-big" : ""}${floating ? " xcord-sp-floating" : ""}`}
            aria-label="Spotify"
            style={{ "--xcord-sp-progress": `${(pos / track.duration) * 100}%` } as React.CSSProperties}
        >
            {cover && <img className="xcord-sp-tint" src={cover} alt="" />}
            <div className="xcord-sp-top">
                {cover ? <img src={cover} alt="" /> : <span className="xcord-sp-nocover"><Icon d={SPOTIFY} /></span>}
                <div className="xcord-sp-meta">
                    <div className="xcord-sp-title" title={track.name}>{track.name}</div>
                    <div className="xcord-sp-artist" title={artists}>{artists}</div>
                </div>
                {!expanded && play}
                {expanded && track.id && (
                    <Btn d={SPOTIFY} label="Ouvrir dans Spotify" className="xcord-sp-logo" onClick={() => void VencordNative.native.openExternal(`https://open.spotify.com/track/${track.id}`)} />
                )}
                <Btn d={floating ? DOCK : DETACH} label={floating ? "Remettre au-dessus du profil" : "Détacher"} onClick={() => set("floating", !floating)} />
                {!floating && <Btn d={expanded ? DOWN : UP} label={expanded ? "Réduire" : "Agrandir"} onClick={() => set("expanded", !expanded)} />}
            </div>

            {expanded && <>
                {lyrics && <Lyrics track={track} position={pos} />}
                <input
                    type="range"
                    className="xcord-sp-slider"
                    aria-label="Position dans le titre"
                    aria-valuetext={formatTime(pos)}
                    min={0}
                    max={track.duration}
                    step={5000}
                    value={pos}
                    onChange={e => setDragging(Number(e.currentTarget.value))}
                    onPointerUp={commitSeek}
                    onKeyUp={commitSeek}
                    onBlur={commitSeek}
                />
                <div className="xcord-sp-controls">
                    <span>{formatTime(pos)}</span>
                    <Btn d={PREV} label="Précédent" onClick={() => void spotify("POST", "previous")} />
                    {play}
                    <Btn d={NEXT} label="Suivant" onClick={() => void spotify("POST", "next")} />
                    <Btn d={LYRICS} label="Paroles" aria-pressed={lyrics} className="xcord-sp-lyrics-btn" onClick={() => set("lyrics", !lyrics)} />
                    <span>{formatTime(track.duration)}</span>
                </div>
                {floating && <Volume />}
            </>}
        </section>
    );
}

function FloatingPlayer() {
    const { track } = usePlayer();
    const settings = playerSettings();
    const box = useRef<HTMLDivElement>(null);
    const [spot, setSpot] = useState({ x: settings.x ?? 24, y: settings.y ?? 96 });
    const visible = !!track && settings.floating;

    const place = (x: number, y: number) => {
        const next = clampSpot(x, y, { width: box.current!.offsetWidth, height: box.current!.offsetHeight }, { width: window.innerWidth, height: window.innerHeight });
        setSpot(next);
        return next;
    };

    useEffect(() => {
        if (!visible) return;
        const fit = () => place(settings.x ?? 24, settings.y ?? 96);
        fit();
        window.addEventListener("resize", fit);
        return () => window.removeEventListener("resize", fit);
    }, [visible]);

    if (!visible) return null;
    return (
        <div
            ref={box}
            className="xcord-sp-window"
            style={{ right: spot.x, bottom: spot.y }}
            onPointerDown={event => {
                if ((event.target as Element).closest("button, input, .xcord-sp-lyrics")) return;
                event.preventDefault();
                const el = event.currentTarget;
                const from = { x: event.clientX, y: event.clientY };
                let last = spot;
                const move = (e: PointerEvent) => { last = place(spot.x + from.x - e.clientX, spot.y + from.y - e.clientY); };
                el.setPointerCapture(event.pointerId);
                el.addEventListener("pointermove", move);
                el.addEventListener("lostpointercapture", () => {
                    el.removeEventListener("pointermove", move);
                    settings.x = last.x;
                    settings.y = last.y;
                }, { once: true });
            }}
        >
            <Player floating />
        </div>
    );
}

function useCardState(): CardState {
    return usePlayer().track && !playerSettings().floating ? "show" : null;
}

let unmount: (() => void) | undefined;

export default definePlugin({
    name: NAME,
    title: "Lecteur Spotify",
    description: "Affiche la musique Spotify en cours au-dessus de ton profil, en bas à gauche, avec les paroles synchronisées. Les boutons demandent Spotify Premium. Ouvrir les paroles envoie le titre et l'artiste au site lrclib.net.",
    category: "interface",
    enabledByDefault: true,
    settings: {
        expanded: { type: "boolean", label: "Lecteur en grand", description: "Affiche la progression et tous les boutons.", default: true },
        lyrics: { type: "boolean", label: "Paroles", description: "Affiche les paroles dans le grand lecteur.", default: false },
        floating: { type: "boolean", label: "Lecteur flottant", description: "Une fenêtre à poser où tu veux dans Discord, avec la pochette en grand et le volume.", default: false }
    },
    start() {
        // Pick up a song that was already playing before the plugin started.
        const track = SpotifyStore?.getTrack?.() ?? null;
        const socket = SpotifyStore?.getActiveSocketAndDevice?.()?.socket;
        const startTime = socket ? SpotifyStore.getPlayerState(socket.accountId)?.startTime : undefined;
        setState({ track, isPlaying: !!track, position: startTime ? Date.now() - startTime : 0, at: Date.now() });

        FluxDispatcher.subscribe("SPOTIFY_PLAYER_STATE", onPlayerState);
        addAccountCard({ id: NAME, title: "Spotify", icon: SPOTIFY, order: 20, auto: true, useCardState, Card: Player });
        unmount = mount(<ErrorBoundary noop><FloatingPlayer /></ErrorBoundary>);
    },

    stop() {
        FluxDispatcher.unsubscribe("SPOTIFY_PLAYER_STATE", onPlayerState);
        setState({ track: null });
        removeAccountCard(NAME);
        unmount?.();
    },

    onSettingChange() {
        listeners.forEach(l => l());
    }
});
