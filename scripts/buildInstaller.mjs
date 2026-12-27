#!/usr/bin/node
/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// @ts-check

import { execFileSync } from "child_process";
import { createHash } from "crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

import { gitHash } from "./build/common.mjs";
import { xcordVersion } from "./utils.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
const OUT_DIR = join(DIST, "xcord-installer");
const PAYLOAD_DIR = join(OUT_DIR, "payload");
const RELEASE_DIR = join(DIST, "release");
const SOURCE_FILE = join(ROOT, "scripts", "xcord-installer.cs");
const OUTPUT_EXE = join(OUT_DIR, "xCord-Installer.exe");
const FRAMEWORK_DIR = join(process.env.WINDIR ?? "C:\\Windows", "Microsoft.NET", "Framework64", "v4.0.30319");
const CSC = join(FRAMEWORK_DIR, "csc.exe");
const BUILD_VERSION = `${xcordVersion()}@${gitHash}`;

/** @type {{ src: string, name: string }[]} */
const RUNTIME_FILES = [
    { src: join(DIST, "patcher.js"), name: "patcher.js" },
    { src: join(DIST, "preload.js"), name: "preload.js" },
    { src: join(DIST, "renderer.js"), name: "renderer.js" },
    { src: join(DIST, "renderer.css"), name: "renderer.css" },
    { src: join(DIST, "vencordDesktopMain.js"), name: "vencordDesktopMain.js" },
    { src: join(DIST, "vencordDesktopPreload.js"), name: "vencordDesktopPreload.js" },
    { src: join(DIST, "vencordDesktopRenderer.js"), name: "vencordDesktopRenderer.js" },
    { src: join(DIST, "vencordDesktopRenderer.css"), name: "vencordDesktopRenderer.css" },
    { src: join(DIST, "Installer", "VencordInstallerCli.exe"), name: "VencordInstallerCli.exe" }
];

async function ensureInstallerCli() {
    const cli = RUNTIME_FILES.find(file => file.name === "VencordInstallerCli.exe");
    if (!cli || existsSync(cli.src)) return;

    console.log("[xCord] Downloading installer CLI...");
    mkdirSync(dirname(cli.src), { recursive: true });
    const res = await fetch("https://github.com/Vencord/Installer/releases/latest/download/VencordInstallerCli.exe", {
        headers: { "User-Agent": "xCord Installer Builder" }
    });
    if (!res.ok)
        throw new Error(`Failed to download installer CLI: ${res.status} ${res.statusText}`);

    writeFileSync(cli.src, Buffer.from(await res.arrayBuffer()), { mode: 0o755 });
}

function sha256(path) {
    return createHash("sha256").update(readFileSync(path)).digest("hex");
}

await ensureInstallerCli();

if (!existsSync(CSC))
    throw new Error(`C# compiler not found at ${CSC}`);

rmSync(OUT_DIR, { recursive: true, force: true });
mkdirSync(PAYLOAD_DIR, { recursive: true });

for (const file of RUNTIME_FILES)
    copyFileSync(file.src, join(PAYLOAD_DIR, file.name));

writeFileSync(join(PAYLOAD_DIR, "version.txt"), BUILD_VERSION, "utf8");

const embeddedFiles = [...RUNTIME_FILES, { src: join(PAYLOAD_DIR, "version.txt"), name: "version.txt" }];
const resourceArgs = embeddedFiles.map(file => `/resource:${join(PAYLOAD_DIR, file.name)},res_${file.name}`);
const referenceArgs = ["System.dll", "System.Core.dll", "System.Drawing.dll", "System.Web.Extensions.dll", "System.Windows.Forms.dll"].map(name => `/reference:${join(FRAMEWORK_DIR, name)}`);

execFileSync(CSC, [
    "/nologo",
    "/target:winexe",
    "/optimize+",
    "/platform:anycpu",
    `/out:${OUTPUT_EXE}`,
    ...referenceArgs,
    ...resourceArgs,
    SOURCE_FILE
], { stdio: "inherit", cwd: ROOT });

if (!existsSync(OUTPUT_EXE))
    throw new Error(`Compiler did not create ${OUTPUT_EXE}`);

const remoteFiles = [
    ...RUNTIME_FILES.filter(file => file.name !== "VencordInstallerCli.exe").map(file => ({
        name: file.name,
        dest: `dist/${file.name}`,
        sha256: sha256(join(PAYLOAD_DIR, file.name))
    })),
    {
        name: "version.txt",
        dest: "dist/version.txt",
        sha256: sha256(join(PAYLOAD_DIR, "version.txt"))
    }
];

rmSync(RELEASE_DIR, { recursive: true, force: true });
mkdirSync(RELEASE_DIR, { recursive: true });
for (const file of remoteFiles)
    copyFileSync(join(PAYLOAD_DIR, file.name), join(RELEASE_DIR, file.name));
writeFileSync(join(RELEASE_DIR, "manifest.json"), JSON.stringify({ version: BUILD_VERSION, files: remoteFiles }, null, 4) + "\n", "utf8");

console.log(`[xCord] Installer written to ${OUTPUT_EXE}`);
console.log(`[xCord] Release manifest written to ${RELEASE_DIR}`);
console.log(`[xCord] Payload files: ${readdirSync(PAYLOAD_DIR).length}`);
console.log(`[xCord] Installer SHA256: ${sha256(OUTPUT_EXE)}`);
