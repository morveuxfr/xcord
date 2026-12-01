/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { IpcEvents } from "@shared/IpcEvents";
import { createHash } from "crypto";
import { ipcMain } from "electron";
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "fs";
import { dirname, join } from "path";

import { DATA_DIR } from "./utils/constants";
import { fetchBuffer, fetchJson } from "./utils/http";

const REPO = "morveuxfr/xcord";
const RAW_BASE = `https://raw.githubusercontent.com/${REPO}/main/release/`;
const SAFE_NAME = /^[A-Za-z0-9._-]+$/;
const DEST_PREFIX = "dist/";

interface RemoteFile {
    name: string;
    dest: string;
    sha256?: string;
}

interface Manifest {
    version: string;
    files: RemoteFile[];
}

export interface XcordUpdateStatus {
    /** false when this install cannot be updated in place (web, dev install, missing version marker) */
    supported: boolean;
    /** an update is published and is not the build currently running */
    available: boolean;
    /** an update was downloaded and only needs a restart */
    restartRequired: boolean;
    /** version of the build currently running */
    localVersion: string;
    /** latest published version, empty when the check failed */
    remoteVersion: string;
    fileCount: number;
    error?: string;
}

export interface XcordUpdateResult {
    ok: boolean;
    version?: string;
    error?: string;
}

/**
 * Directory holding the runtime bundle (patcher.js, renderer.js, ...).
 * `__dirname` is where the running bundle was loaded from, so it comes first;
 * DATA_DIR is only a fallback for layouts where the two are not the same.
 */
const DIST_DIR = [__dirname, join(DATA_DIR, "dist")]
    .find(dir => existsSync(join(dir, "version.txt")))
    ?? __dirname;

const VERSION_FILE = join(DIST_DIR, "version.txt");

function readVersionFile() {
    try {
        return readFileSync(VERSION_FILE, "utf8").trim();
    } catch {
        return "";
    }
}

/**
 * Version of the bundle that is actually running. Read once at startup: an external
 * updater (logon task) may rewrite version.txt underneath us, and the running code
 * would still be the old one until Discord restarts.
 */
const BOOT_VERSION = readVersionFile();

/** Set once an update has been written to disk and only a restart is missing. */
let appliedVersion = "";
let applying: Promise<XcordUpdateResult> | null = null;

const isSupported = Boolean(BOOT_VERSION);

function log(...args: unknown[]) {
    console.log("[xCord:Updater]", ...args);
}

function revision(version: string) {
    const match = /-r(\d+)@/.exec(version ?? "");
    return match ? Number(match[1]) : 0;
}

function sha256(bytes: Buffer) {
    return createHash("sha256").update(bytes).digest("hex");
}

function cacheBust(url: string) {
    return `${url}${url.includes("?") ? "&" : "?"}cb=${Date.now()}`;
}

const REQUEST_INIT: RequestInit = {
    cache: "no-store",
    headers: { "User-Agent": "xCord-Updater" }
};

function download(name: string) {
    return fetchBuffer(cacheBust(RAW_BASE + name), REQUEST_INIT);
}

function parseManifest(raw: unknown): Manifest {
    if (typeof raw !== "object" || raw === null) throw new Error("Manifest is not an object");

    const { version, files } = raw as Record<string, unknown>;
    if (typeof version !== "string" || !version.trim()) throw new Error("Manifest has no version");
    if (!Array.isArray(files) || !files.length) throw new Error("Manifest has no files");

    const parsed = files.map((entry): RemoteFile => {
        if (typeof entry !== "object" || entry === null) throw new Error("Malformed manifest entry");

        const { name, dest, sha256: hash } = entry as Record<string, unknown>;
        if (typeof name !== "string" || !SAFE_NAME.test(name)) throw new Error(`Unsafe file name: ${String(name)}`);

        const target = typeof dest === "string" && dest ? dest : DEST_PREFIX + name;
        if (!target.startsWith(DEST_PREFIX) || !SAFE_NAME.test(target.slice(DEST_PREFIX.length)))
            throw new Error(`Unsafe destination: ${target}`);

        return {
            name,
            dest: target,
            sha256: typeof hash === "string" && /^[a-f0-9]{64}$/i.test(hash) ? hash.toLowerCase() : undefined
        };
    });

    return { version: version.trim(), files: parsed };
}

async function fetchManifest() {
    return parseManifest(await fetchJson<unknown>(cacheBust(RAW_BASE + "manifest.json"), REQUEST_INIT));
}

function targetPath(file: RemoteFile) {
    return join(DIST_DIR, file.dest.slice(DEST_PREFIX.length));
}

/** Compares the published manifest with the build that is running right now. */
function isUpdateAvailable(manifest: Manifest) {
    const local = appliedVersion || BOOT_VERSION;
    if (manifest.version === local) return false;

    const remoteRev = revision(manifest.version);
    const localRev = revision(local);
    if (remoteRev !== localRev) return remoteRev > localRev;

    // same revision: trust the file hashes
    return manifest.files.some(file => {
        if (!file.sha256) return false;
        try {
            return sha256(readFileSync(targetPath(file))) !== file.sha256;
        } catch {
            return true;
        }
    });
}

export async function checkXcordUpdate(): Promise<XcordUpdateStatus> {
    const base: XcordUpdateStatus = {
        supported: isSupported,
        available: false,
        restartRequired: Boolean(appliedVersion),
        localVersion: BOOT_VERSION,
        remoteVersion: "",
        fileCount: 0
    };

    if (!isSupported)
        return { ...base, error: "Cette installation ne gère pas les mises à jour automatiques." };

    try {
        const manifest = await fetchManifest();
        return {
            ...base,
            remoteVersion: manifest.version,
            fileCount: manifest.files.length,
            available: !appliedVersion && isUpdateAvailable(manifest)
        };
    } catch (error) {
        log("check failed:", error);
        return { ...base, error: error instanceof Error ? error.message : String(error) };
    }
}

async function doApply(): Promise<XcordUpdateResult> {
    if (!isSupported)
        return { ok: false, error: "Cette installation ne gère pas les mises à jour automatiques." };

    const manifest = await fetchManifest();

    // download and verify everything before touching a single installed file
    const downloads: Array<{ file: RemoteFile; bytes: Buffer; }> = [];
    for (const file of manifest.files) {
        const bytes = await download(file.name);
        if (file.sha256 && sha256(bytes) !== file.sha256)
            throw new Error(`Empreinte invalide pour ${file.name}`);
        downloads.push({ file, bytes });
    }

    const backups = new Map<string, Buffer | null>();
    const temporaries: string[] = [];

    try {
        for (const { file, bytes } of downloads) {
            const path = targetPath(file);
            if (!backups.has(path))
                backups.set(path, existsSync(path) ? readFileSync(path) : null);

            const temporary = `${path}.xcord-new`;
            temporaries.push(temporary);
            writeFileSync(temporary, bytes);
            renameSync(temporary, path);
        }

        writeFileSync(VERSION_FILE, manifest.version, "utf8");
    } catch (error) {
        for (const [path, bytes] of backups) {
            try {
                if (bytes) writeFileSync(path, bytes);
                else rmSync(path, { force: true });
            } catch (restoreError) {
                log("rollback failed for", path, restoreError);
            }
        }
        throw error;
    } finally {
        for (const temporary of temporaries) {
            try {
                rmSync(temporary, { force: true });
            } catch { /* already renamed */ }
        }
    }

    appliedVersion = manifest.version;
    log(`installed ${manifest.version} (${manifest.files.length} files) in ${dirname(DIST_DIR)}`);
    return { ok: true, version: manifest.version };
}

export function applyXcordUpdate(): Promise<XcordUpdateResult> {
    applying ??= doApply()
        .catch((error): XcordUpdateResult => {
            log("apply failed:", error);
            return { ok: false, error: error instanceof Error ? error.message : String(error) };
        })
        .finally(() => {
            applying = null;
        });

    return applying;
}

ipcMain.handle(IpcEvents.XCORD_UPDATE_CHECK, () => checkXcordUpdate());
ipcMain.handle(IpcEvents.XCORD_UPDATE_APPLY, () => applyXcordUpdate());
