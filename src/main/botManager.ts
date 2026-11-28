/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { IpcEvents } from "@shared/IpcEvents";
import { ChildProcessWithoutNullStreams, execFile, spawn } from "child_process";
import { app, BrowserWindow, dialog, ipcMain } from "electron";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "fs";
import { cpus } from "os";
import { basename, isAbsolute, join, resolve, sep } from "path";

import { SETTINGS_DIR } from "./utils/constants";

export type BotStatus = "stopped" | "starting" | "running" | "crashed";

export interface BotConfig {
    id: string;
    name: string;
    folder: string;
    language: string;
    entry: string;
    command: string;
    env: Record<string, string>;
    group: string;
    autoStart: boolean;
    autoRestart: boolean;
}

export interface BotLog {
    time: number;
    stream: "out" | "err" | "system";
    line: string;
}

export interface BotRuntime {
    status: BotStatus;
    pid?: number;
    startedAt?: number;
    cpu: number;
    memory: number;
    exitCode?: number;
}

export interface BotHistoryEvent {
    id: string;
    botId: string;
    type: "start" | "stop" | "crash";
    time: number;
    detail?: string;
}

export interface BotManagerState {
    bots: BotConfig[];
    runtime: Record<string, BotRuntime>;
    logs: Record<string, BotLog[]>;
    history: BotHistoryEvent[];
}

export type BotManagerEvent =
    | { type: "state"; state: BotManagerState; }
    | { type: "log"; botId: string; log: BotLog; }
    | { type: "notice"; title: string; body: string; };

interface PersistedState {
    bots: BotConfig[];
    history: BotHistoryEvent[];
}

const STATE_PATH = join(SETTINGS_DIR, "bot-manager.json");
const MAX_LOG_LINES = 1200;
const MAX_HISTORY = 200;
const STATS_INTERVAL = 2500;
const RESTART_DELAY = 1800;

let persisted: PersistedState = { bots: [], history: [] };
const children = new Map<string, ChildProcessWithoutNullStreams>();
const desired = new Map<string, boolean>();
const runtime = new Map<string, BotRuntime>();
const logs = new Map<string, BotLog[]>();
const buffers = new Map<string, string>();
const lastCpu = new Map<string, { value: number; time: number; }>();
const restartTimers = new Map<string, NodeJS.Timeout>();
let initialized = false;

function emptyRuntime(): BotRuntime {
    return { status: "stopped", cpu: 0, memory: 0 };
}

function loadState() {
    try {
        const parsed = JSON.parse(readFileSync(STATE_PATH, "utf-8")) as Partial<PersistedState>;
        persisted = {
            bots: Array.isArray(parsed.bots) ? parsed.bots : [],
            history: Array.isArray(parsed.history) ? parsed.history : []
        };
    } catch {
        persisted = { bots: [], history: [] };
    }

    for (const bot of persisted.bots) {
        runtime.set(bot.id, emptyRuntime());
        if (!logs.has(bot.id)) logs.set(bot.id, []);
    }
}

function saveState() {
    try {
        mkdirSync(SETTINGS_DIR, { recursive: true });
        writeFileSync(STATE_PATH, JSON.stringify(persisted, null, 4));
    } catch (error) {
        console.error("[xCord:BotManager] Failed to save state", error);
    }
}

function getState(): BotManagerState {
    const runtimeState: Record<string, BotRuntime> = {};
    const logState: Record<string, BotLog[]> = {};

    for (const bot of persisted.bots) {
        runtimeState[bot.id] = { ...(runtime.get(bot.id) ?? emptyRuntime()) };
        logState[bot.id] = (logs.get(bot.id) ?? []).slice();
    }

    return {
        bots: persisted.bots.map(bot => ({ ...bot, env: { ...bot.env } })),
        runtime: runtimeState,
        logs: logState,
        history: persisted.history.slice()
    };
}

function emit(event: BotManagerEvent) {
    for (const window of BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed()) window.webContents.send(IpcEvents.BOT_MANAGER_EVENT, event);
    }
}

function emitState() {
    emit({ type: "state", state: getState() });
}

function secretsFor(bot: BotConfig) {
    return Object.values(bot.env)
        .filter(value => value.length >= 6)
        .sort((a, b) => b.length - a.length);
}

function redact(text: string, bot: BotConfig) {
    let out = text;
    for (const secret of secretsFor(bot)) out = out.split(secret).join("[REDACTED]");
    return out
        .replace(/\b[Dd]iscord[A-Za-z0-9_.-]{20,}\b/g, "[REDACTED]")
        .replace(/\b(?:sk|pk|api|bot|ghp|glpat)[-_][A-Za-z0-9_-]{16,}/gi, "[REDACTED]");
}

function appendLog(botId: string, stream: BotLog["stream"], text: string) {
    const bot = persisted.bots.find(item => item.id === botId);
    if (!bot) return;

    const parts = `${buffers.get(botId) ?? ""}${text}`.split(/\r?\n/);
    buffers.set(botId, parts.pop() ?? "");

    for (const raw of parts) {
        const line = redact(raw, bot).trimEnd();
        if (!line) continue;
        const log: BotLog = { time: Date.now(), stream, line };
        const list = logs.get(botId) ?? [];
        list.push(log);
        if (list.length > MAX_LOG_LINES) list.splice(0, list.length - MAX_LOG_LINES);
        logs.set(botId, list);
        emit({ type: "log", botId, log });
    }
}

function addHistory(botId: string, type: BotHistoryEvent["type"], detail?: string) {
    const event: BotHistoryEvent = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        botId,
        type,
        time: Date.now(),
        detail: detail ? redact(detail, persisted.bots.find(b => b.id === botId) ?? { env: {} } as BotConfig) : undefined
    };
    persisted.history.push(event);
    if (persisted.history.length > MAX_HISTORY) persisted.history.splice(0, persisted.history.length - MAX_HISTORY);
    saveState();
    emitState();
}

function splitCommand(command: string) {
    const parts: string[] = [];
    const regex = /"([^"]*)"|'([^']*)'|(\S+)/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(command))) parts.push(match[1] ?? match[2] ?? match[3]);
    return parts;
}

function resolveExecutable(command: string) {
    if (process.platform !== "win32") return command;
    const name = basename(command).toLowerCase();
    const mapping: Record<string, string> = {
        npm: "npm.cmd",
        npx: "npx.cmd",
        pnpm: "pnpm.cmd",
        yarn: "yarn.cmd",
        python: "python.exe",
        pip: "pip.exe"
    };
    return mapping[name] ?? command;
}

function buildSpawnArgs(bot: BotConfig) {
    const raw = splitCommand(bot.command.trim() || "node {entry}");
    const expanded = raw.map(part =>
        part.replaceAll("{entry}", bot.entry || "index.js").replaceAll("{folder}", bot.folder)
    );
    const [command, ...args] = expanded;
    return { command: resolveExecutable(command), args };
}

function validateConfig(config: BotConfig) {
    if (!config.name?.trim()) throw new Error("Nom requis.");
    if (!isAbsolute(config.folder) || !existsSync(config.folder) || !statSync(config.folder).isDirectory()) throw new Error("Dossier introuvable.");
    if (config.entry) {
        const folder = resolve(config.folder);
        const target = resolve(folder, config.entry);
        if (target !== folder && !target.startsWith(`${folder}${sep}`)) throw new Error("Fichier de démarrage hors du dossier.");
    }
    for (const [key, value] of Object.entries(config.env ?? {})) {
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) throw new Error(`Variable invalide : ${key}`);
        if (typeof value !== "string") throw new Error(`Valeur invalide pour ${key}`);
    }
}

function sanitizeConfig(config: BotConfig): BotConfig {
    return {
        id: config.id,
        name: config.name.trim().slice(0, 120),
        folder: config.folder,
        language: (config.language || "Node.js").slice(0, 40),
        entry: (config.entry || "").slice(0, 240),
        command: (config.command || "node {entry}").slice(0, 800),
        env: Object.fromEntries(Object.entries(config.env ?? {}).map(([key, value]) => [key, String(value)])),
        group: (config.group || "").slice(0, 80),
        autoStart: Boolean(config.autoStart),
        autoRestart: Boolean(config.autoRestart)
    };
}

function startBot(botId: string) {
    const bot = persisted.bots.find(item => item.id === botId);
    if (!bot) throw new Error("Bot introuvable.");
    if (children.has(botId)) return;

    const timer = restartTimers.get(botId);
    if (timer) {
        clearTimeout(timer);
        restartTimers.delete(botId);
    }

    validateConfig(bot);
    desired.set(botId, true);
    runtime.set(botId, { ...emptyRuntime(), status: "starting" });
    emitState();

    const { command, args } = buildSpawnArgs(bot);
    let child: ChildProcessWithoutNullStreams;
    try {
        child = spawn(command, args, {
            cwd: bot.folder,
            env: { ...process.env, ...bot.env },
            shell: false,
            windowsHide: true
        });
    } catch (error) {
        runtime.set(botId, { ...emptyRuntime(), status: "crashed", exitCode: -1 });
        appendLog(botId, "system", `Échec du lancement : ${String(error)}\n`);
        addHistory(botId, "crash", String(error));
        return;
    }

    children.set(botId, child);
    const startedAt = Date.now();
    runtime.set(botId, { status: "running", pid: child.pid, startedAt, cpu: 0, memory: 0 });
    lastCpu.delete(botId);
    const startMessage = `Démarré : ${command} ${args.join(" ")}`.trim();
    appendLog(botId, "system", `${startMessage}\n`);
    addHistory(botId, "start");

    child.stdout.on("data", chunk => appendLog(botId, "out", chunk.toString()));
    child.stderr.on("data", chunk => appendLog(botId, "err", chunk.toString()));
    child.on("error", error => appendLog(botId, "err", `${String(error)}\n`));

    child.on("exit", (code, signal) => {
        if (children.get(botId) !== child) return;
        children.delete(botId);
        buffers.set(botId, "");
        lastCpu.delete(botId);
        const wasDesired = desired.get(botId) === true;
        const crashed = wasDesired && code !== 0;
        runtime.set(botId, {
            ...emptyRuntime(),
            status: crashed ? "crashed" : "stopped",
            exitCode: code ?? undefined
        });
        appendLog(botId, "system", `Terminé (code ${code ?? "?"}${signal ? `, signal ${signal}` : ""})\n`);
        addHistory(botId, crashed ? "crash" : "stop", code == null ? undefined : `code ${code}`);

        if (crashed) {
            emit({ type: "notice", title: `Bot crashé : ${bot.name}`, body: `Code ${code ?? "?"}` });
            if (bot.autoRestart) {
                const timer = setTimeout(() => {
                    restartTimers.delete(botId);
                    if (desired.get(botId)) startBot(botId);
                }, RESTART_DELAY);
                restartTimers.set(botId, timer);
            }
        }
        emitState();
    });
}

function stopBot(botId: string) {
    desired.set(botId, false);
    const timer = restartTimers.get(botId);
    if (timer) {
        clearTimeout(timer);
        restartTimers.delete(botId);
    }

    const child = children.get(botId);
    if (!child?.pid) {
        runtime.set(botId, emptyRuntime());
        emitState();
        return;
    }

    try {
        child.kill("SIGTERM");
    } catch {
        try { child.kill("SIGKILL"); } catch { /* process already gone */ }
    }
    addHistory(botId, "stop", "arrêt demandé");
    runtime.set(botId, { ...emptyRuntime(), status: "starting" });
    emitState();
}

function sampleStats() {
    for (const [botId, child] of children) {
        const pid = Number(child.pid);
        if (!pid) continue;

        const script = `$p=Get-Process -Id ${pid} -ErrorAction SilentlyContinue; if($p){ "{0}|{1}" -f $p.CPU,$p.WorkingSet64 }`;
        execFile("powershell.exe", ["-NoProfile", "-Command", script], { timeout: 3000, windowsHide: true }, (error, stdout) => {
            if (error || !stdout.trim()) return;
            const [cpuRaw, memoryRaw] = stdout.trim().split("|");
            const cpuNow = Number(cpuRaw);
            const now = Date.now();
            if (!Number.isFinite(cpuNow)) return;

            const previous = lastCpu.get(botId);
            let cpu = 0;
            if (previous) {
                const elapsed = Math.max(1, now - previous.time) / 1000;
                cpu = Math.max(0, (cpuNow - previous.value) / elapsed / Math.max(1, cpus().length) * 100);
            }
            lastCpu.set(botId, { value: cpuNow, time: now });

            const current = runtime.get(botId) ?? emptyRuntime();
            runtime.set(botId, {
                ...current,
                cpu: Math.round(cpu * 10) / 10,
                memory: Math.round(Number(memoryRaw) / 1024 / 1024 * 10) / 10
            });
            emitState();
        });
    }
}

export function initBotManager() {
    if (initialized) return;
    initialized = true;
    loadState();

    app.whenReady().then(() => {
        setInterval(sampleStats, STATS_INTERVAL).unref?.();
        for (const bot of persisted.bots) {
            if (bot.autoStart) startBot(bot.id);
        }
    });

    app.on("before-quit", () => {
        for (const [botId, child] of children) {
            desired.set(botId, false);
            const timer = restartTimers.get(botId);
            if (timer) clearTimeout(timer);
            restartTimers.delete(botId);
            try { child.kill("SIGTERM"); } catch { /* process already gone */ }
        }
    });
}

export function registerBotManagerIpc() {
    ipcMain.handle(IpcEvents.BOT_MANAGER_GET_STATE, () => getState());

    ipcMain.handle(IpcEvents.BOT_MANAGER_PICK_FOLDER, async () => {
        const result = await dialog.showOpenDialog({
            title: "xCord Bot Manager",
            properties: ["openDirectory"]
        });
        return result.canceled ? null : result.filePaths[0] ?? null;
    });

    ipcMain.handle(IpcEvents.BOT_MANAGER_ADD_BOT, (_event, config: BotConfig) => {
        const bot = sanitizeConfig({ ...config, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` });
        validateConfig(bot);
        persisted.bots.push(bot);
        runtime.set(bot.id, emptyRuntime());
        logs.set(bot.id, []);
        saveState();
        emitState();
        return bot;
    });

    ipcMain.handle(IpcEvents.BOT_MANAGER_UPDATE_BOT, (_event, id: string, patch: Partial<BotConfig>) => {
        const index = persisted.bots.findIndex(bot => bot.id === id);
        if (index === -1) throw new Error("Bot introuvable.");
        const next = sanitizeConfig({ ...persisted.bots[index], ...patch, id });
        validateConfig(next);
        persisted.bots[index] = next;
        saveState();
        emitState();
        return next;
    });

    ipcMain.handle(IpcEvents.BOT_MANAGER_REMOVE_BOT, (_event, id: string) => {
        stopBot(id);
        persisted.bots = persisted.bots.filter(bot => bot.id !== id);
        runtime.delete(id);
        logs.delete(id);
        buffers.delete(id);
        desired.delete(id);
        saveState();
        emitState();
    });

    ipcMain.handle(IpcEvents.BOT_MANAGER_START, (_event, id: string) => startBot(id));
    ipcMain.handle(IpcEvents.BOT_MANAGER_STOP, (_event, id: string) => stopBot(id));
    ipcMain.handle(IpcEvents.BOT_MANAGER_RESTART, async (_event, id: string) => {
        stopBot(id);
        await new Promise(resolve => setTimeout(resolve, 250));
        startBot(id);
    });

    ipcMain.handle(IpcEvents.BOT_MANAGER_SEND_INPUT, (_event, id: string, input: string) => {
        const child = children.get(id);
        if (!child?.stdin.writable) throw new Error("Bot non démarré.");
        child.stdin.write(`${input}\n`);
    });

    ipcMain.handle(IpcEvents.BOT_MANAGER_CLEAR_LOGS, (_event, id: string) => {
        logs.set(id, []);
        buffers.set(id, "");
        emitState();
    });
}
