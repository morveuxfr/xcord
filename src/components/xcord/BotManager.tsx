/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { showNotification } from "@api/Notifications";
import type { BotConfig, BotManagerEvent, BotManagerState } from "@main/botManager";
import { React, ReactDOM, useEffect, useRef, useState } from "@webpack/common";

type Tab = "dashboard" | "bots" | "terminal" | "stats" | "settings";

const EMPTY_STATE: BotManagerState = { bots: [], runtime: {}, logs: {}, history: [] };
const DEFAULT_CONFIG: BotConfig = {
    id: "",
    name: "",
    folder: "",
    language: "Node.js",
    entry: "index.js",
    command: "node {entry}",
    env: {},
    group: "",
    autoStart: false,
    autoRestart: true
};

const TABS: Array<{ id: Tab; label: string; }> = [
    { id: "dashboard", label: "Dashboard" },
    { id: "bots", label: "Mes bots" },
    { id: "terminal", label: "Terminal" },
    { id: "stats", label: "Statistiques" },
    { id: "settings", label: "Paramètres" }
];

function formatUptime(startedAt?: number) {
    if (!startedAt) return "—";
    const seconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return `${hours}h ${minutes}m ${seconds % 60}s`;
}

function formatMemory(mb: number) {
    return mb >= 1024 ? `${(mb / 1024).toFixed(2)} Go` : `${mb.toFixed(1)} Mo`;
}

function statusLabel(status?: string) {
    return status === "running" ? "En ligne" : status === "starting" ? "Démarrage" : status === "crashed" ? "Crashé" : "Arrêté";
}

function envToText(env: Record<string, string>) {
    return Object.keys(env).map(key => `${key}=`).join("\n");
}

function parseEnv(text: string, previous: Record<string, string>) {
    const env: Record<string, string> = {};
    for (const line of text.split(/\r?\n/)) {
        if (!line.trim() || line.trim().startsWith("#")) continue;
        const index = line.indexOf("=");
        if (index === -1) continue;
        const key = line.slice(0, index).trim();
        const value = line.slice(index + 1).trim();
        env[key] = value || previous[key] || "";
    }
    return env;
}

function BotManagerDashboard({ onClose }: { onClose(): void; }) {
    const [state, setState] = useState<BotManagerState>(EMPTY_STATE);
    const [tab, setTab] = useState<Tab>("dashboard");
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [form, setForm] = useState<BotConfig>(DEFAULT_CONFIG);
    const [envText, setEnvText] = useState("");
    const [terminalInput, setTerminalInput] = useState("");
    const [toast, setToast] = useState("");
    const logEndRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const unsubscribe = VencordNative.botManager.onEvent(event => {
            const data = event as BotManagerEvent;
            if (data.type === "state") setState(data.state);
            else if (data.type === "log") setState(current => ({
                ...current,
                logs: {
                    ...current.logs,
                    [data.botId]: [...(current.logs[data.botId] ?? []), data.log].slice(-1200)
                }
            }));
            else if (data.type === "notice") void showNotification({ title: data.title, body: data.body, color: "var(--background-brand)" });
        });
        void VencordNative.botManager.getState().then(setState).catch(error => setToast(String(error)));
        return unsubscribe;
    }, []);

    useEffect(() => {
        logEndRef.current?.scrollIntoView({ block: "end" });
    }, [state.logs, selectedId, tab]);

    const selected = state.bots.find(bot => bot.id === selectedId) ?? state.bots[0] ?? null;
    const selectedLogs = selected ? state.logs[selected.id] ?? [] : [];
    const running = state.bots.filter(bot => state.runtime[bot.id]?.status === "running").length;
    const crashed = state.bots.filter(bot => state.runtime[bot.id]?.status === "crashed").length;
    const totalMemory = Object.values(state.runtime).reduce((sum, item) => sum + (item.memory || 0), 0);

    const report = (error: unknown) => setToast(String(error));

    const run = (action: () => Promise<unknown>, message?: string) => {
        void action().then(() => {
            if (message) setToast(message);
        }).catch(report);
    };

    const openNew = () => {
        setForm({ ...DEFAULT_CONFIG });
        setEnvText("");
        setSelectedId(null);
        setTab("settings");
    };

    const openEdit = (bot: BotConfig) => {
        setSelectedId(bot.id);
        setForm({ ...bot, env: {} });
        setEnvText(envToText(bot.env));
        setTab("settings");
    };

    const save = () => {
        const config = { ...form, env: parseEnv(envText, form.env) };
        if (!config.id) run(() => VencordNative.botManager.addBot(config).then(bot => {
            setSelectedId(bot.id);
            setTab("bots");
        }), "Bot ajouté.");
        else {
            if (!selected) return;
            run(() => VencordNative.botManager.updateBot(selected.id, config).then(() => setTab("bots")), "Bot mis à jour.");
        }
    };

    const pickFolder = () => {
        void VencordNative.botManager.pickFolder().then(folder => {
            if (folder) setForm(current => ({ ...current, folder }));
        }).catch(report);
    };

    const grouped = state.bots.reduce<Record<string, BotConfig[]>>((acc, bot) => {
        const key = bot.group || "Sans groupe";
        (acc[key] ??= []).push(bot);
        return acc;
    }, {});

    return ReactDOM.createPortal(
        <div className="bm-overlay" role="dialog" aria-modal="true" aria-label="xCord Bot Manager">
            <div className="bm-shell">
                <aside className="bm-sidebar">
                    <div className="bm-brand">
                        <div className="bm-mark" aria-hidden="true" />
                        <div>
                            <strong>Bot Manager</strong>
                            <span>xCord local</span>
                        </div>
                    </div>
                    <nav className="bm-nav">
                        {TABS.map(item => (
                            <button
                                key={item.id}
                                type="button"
                                className={`bm-nav-item ${tab === item.id ? "active" : ""}`}
                                onClick={() => setTab(item.id)}
                            >
                                {item.label}
                            </button>
                        ))}
                    </nav>
                    <div className="bm-sidebar-foot">
                        <span>{running} en ligne</span>
                        <span>{crashed} crashés</span>
                    </div>
                </aside>

                <main className="bm-main">
                    <header className="bm-header">
                        <div>
                            <h2>{TABS.find(item => item.id === tab)?.label}</h2>
                            <span>Gestion locale des bots</span>
                        </div>
                        <div className="bm-header-actions">
                            <button type="button" className="bm-primary" onClick={openNew}>Ajouter un bot</button>
                            <button type="button" className="bm-icon" aria-label="Fermer" onClick={onClose}>×</button>
                        </div>
                    </header>

                    {toast && <div className="bm-toast" onClick={() => setToast("")}>{toast}</div>}

                    <div className="bm-content">
                        {tab === "dashboard" && <>
                            <div className="bm-kpis">
                                <div className="bm-kpi"><span>Bots</span><strong>{state.bots.length}</strong></div>
                                <div className="bm-kpi"><span>En ligne</span><strong>{running}</strong></div>
                                <div className="bm-kpi"><span>Crashés</span><strong>{crashed}</strong></div>
                                <div className="bm-kpi"><span>Mémoire</span><strong>{formatMemory(totalMemory)}</strong></div>
                            </div>
                            <div className="bm-panel">
                                <h3>Activité récente</h3>
                                <div className="bm-list">
                                    {state.history.slice(-12).reverse().map(event => {
                                        const bot = state.bots.find(item => item.id === event.botId);
                                        return (
                                            <div className="bm-row" key={event.id}>
                                                <strong>{bot?.name ?? "Bot supprimé"}</strong>
                                                <span className={`bm-badge ${event.type}`}>{event.type}</span>
                                                <span>{new Date(event.time).toLocaleString()}</span>
                                                {event.detail && <span>{event.detail}</span>}
                                            </div>
                                        );
                                    })}
                                    {!state.history.length && <div className="bm-empty">Aucune activité.</div>}
                                </div>
                            </div>
                        </>}

                        {tab === "bots" && Object.entries(grouped).map(([group, bots]) => (
                            <div className="bm-group" key={group}>
                                <h3>{group}</h3>
                                <div className="bm-cards">
                                    {bots.map(bot => {
                                        const runtime = state.runtime[bot.id];
                                        return (
                                            <div className="bm-card" key={bot.id}>
                                                <div className="bm-card-head">
                                                    <div>
                                                        <strong>{bot.name}</strong>
                                                        <span>{bot.language} · {bot.folder}</span>
                                                    </div>
                                                    <span className={`bm-status ${runtime?.status ?? "stopped"}`}>{statusLabel(runtime?.status)}</span>
                                                </div>
                                                <div className="bm-card-stats">
                                                    <span>PID {runtime?.pid ?? "—"}</span>
                                                    <span>{formatUptime(runtime?.startedAt)}</span>
                                                    <span>CPU {runtime?.cpu?.toFixed(1) ?? "0.0"}%</span>
                                                    <span>{formatMemory(runtime?.memory ?? 0)}</span>
                                                </div>
                                                <div className="bm-card-actions">
                                                    <button type="button" onClick={() => run(() => VencordNative.botManager.startBot(bot.id))}>Démarrer</button>
                                                    <button type="button" onClick={() => run(() => VencordNative.botManager.stopBot(bot.id))}>Arrêter</button>
                                                    <button type="button" onClick={() => run(() => VencordNative.botManager.restartBot(bot.id))}>Redémarrer</button>
                                                    <button type="button" onClick={() => { setSelectedId(bot.id); setTab("terminal"); }}>Terminal</button>
                                                    <button type="button" onClick={() => openEdit(bot)}>Paramètres</button>
                                                    <button type="button" className="bm-danger" onClick={() => run(() => VencordNative.botManager.removeBot(bot.id), "Bot supprimé.")}>Supprimer</button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        ))}

                        {tab === "terminal" && <>
                            <div className="bm-terminal-bar">
                                <select value={selected?.id ?? ""} onChange={event => setSelectedId(event.target.value)}>
                                    {state.bots.map(bot => <option key={bot.id} value={bot.id}>{bot.name}</option>)}
                                </select>
                                <button type="button" onClick={() => selected && run(() => VencordNative.botManager.clearLogs(selected.id))}>Nettoyer</button>
                            </div>
                            <div className="bm-terminal">
                                {selectedLogs.map((log, index) => (
                                    <div className={`bm-log ${log.stream}`} key={`${log.time}-${index}`}>
                                        <span>{new Date(log.time).toLocaleTimeString()}</span>
                                        <code>{log.line}</code>
                                    </div>
                                ))}
                                {!selectedLogs.length && <div className="bm-empty">Aucun log.</div>}
                                <div ref={logEndRef} />
                            </div>
                            <div className="bm-terminal-input">
                                <input
                                    value={terminalInput}
                                    placeholder={selected ? `Commande pour ${selected.name}...` : "Sélectionne un bot"}
                                    onChange={event => setTerminalInput(event.target.value)}
                                    onKeyDown={event => {
                                        if (event.key !== "Enter" || !selected || !terminalInput.trim()) return;
                                        run(() => VencordNative.botManager.sendInput(selected.id, terminalInput));
                                        setTerminalInput("");
                                    }}
                                />
                                <button type="button" onClick={() => {
                                    if (!selected || !terminalInput.trim()) return;
                                    run(() => VencordNative.botManager.sendInput(selected.id, terminalInput));
                                    setTerminalInput("");
                                }}>Envoyer</button>
                            </div>
                        </>}

                        {tab === "stats" && <div className="bm-panel">
                            <h3>Ressources en direct</h3>
                            <div className="bm-table">
                                <div className="bm-table-head"><span>Bot</span><span>Statut</span><span>CPU</span><span>RAM</span><span>Uptime</span></div>
                                {state.bots.map(bot => {
                                    const item = state.runtime[bot.id];
                                    return (
                                        <div className="bm-table-row" key={bot.id}>
                                            <span>{bot.name}</span>
                                            <span className={`bm-status ${item?.status ?? "stopped"}`}>{statusLabel(item?.status)}</span>
                                            <span><i className="bm-bar"><b style={{ width: `${Math.min(100, item?.cpu ?? 0)}%` }} /></i>{item?.cpu?.toFixed(1) ?? "0.0"}%</span>
                                            <span>{formatMemory(item?.memory ?? 0)}</span>
                                            <span>{formatUptime(item?.startedAt)}</span>
                                        </div>
                                    );
                                })}
                                {!state.bots.length && <div className="bm-empty">Aucun bot.</div>}
                            </div>
                        </div>}

                        {tab === "settings" && <div className="bm-panel bm-form">
                            <h3>{form.id ? "Paramètres du bot" : "Nouveau bot"}</h3>
                            <label>Nom<input value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} /></label>
                            <label>Dossier local
                                <div className="bm-folder">
                                    <input value={form.folder} readOnly placeholder="Sélectionner un dossier" />
                                    <button type="button" onClick={pickFolder}>Parcourir</button>
                                </div>
                            </label>
                            <label>Langage
                                <select value={form.language} onChange={event => setForm({ ...form, language: event.target.value })}>
                                    {["Node.js", "TypeScript", "Python", "Bun", "Deno", "Autre"].map(language => <option key={language}>{language}</option>)}
                                </select>
                            </label>
                            <label>Fichier de démarrage<input value={form.entry} onChange={event => setForm({ ...form, entry: event.target.value })} placeholder="index.js" /></label>
                            <label>Commande de lancement<input value={form.command} onChange={event => setForm({ ...form, command: event.target.value })} placeholder="node {entry}" /></label>
                            <label>Groupe<input value={form.group} onChange={event => setForm({ ...form, group: event.target.value })} /></label>
                            <label>Variables d’environnement
                                <textarea
                                    value={envText}
                                    onChange={event => setEnvText(event.target.value)}
                                    placeholder={"TOKEN=\nPORT=3000"}
                                    rows={6}
                                />
                            </label>
                            <div className="bm-switches">
                                <label><input type="checkbox" checked={form.autoStart} onChange={event => setForm({ ...form, autoStart: event.target.checked })} /> Démarrage automatique</label>
                                <label><input type="checkbox" checked={form.autoRestart} onChange={event => setForm({ ...form, autoRestart: event.target.checked })} /> Redémarrage après crash</label>
                            </div>
                            <p className="bm-hint">Les valeurs laissées vides dans les variables conservent la valeur déjà enregistrée. Les secrets sont masqués dans les logs.</p>
                            <div className="bm-form-actions">
                                <button type="button" className="bm-primary" onClick={save}>Enregistrer</button>
                                {form.id && <button type="button" className="bm-danger" onClick={() => run(() => VencordNative.botManager.removeBot(form.id), "Bot supprimé.")}>Supprimer</button>}
                            </div>
                        </div>}
                    </div>
                </main>
            </div>
        </div>,
        document.body
    );
}

export default BotManagerDashboard;
