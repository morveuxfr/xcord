#!/usr/bin/node
/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// @ts-check

// Builds what is published for the official Discord. Run `pnpm build` first (pnpm buildInstaller does it).
//   dist/xcord-installer/Vyx-Installer.exe   the installer, for a GitHub release or to give to someone
//   dist/release/                              what an installed Vyx downloads to update itself

import { execFileSync } from "child_process";
import { createHash } from "crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

import { gitHash } from "./build/common.mjs";
import { xcordVersion } from "./utils.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
const OUT_DIR = join(DIST, "xcord-installer");
const RELEASE_DIR = join(DIST, "release");
const OUTPUT_EXE = join(OUT_DIR, "Vyx-Installer.exe");
const WINDOWS = process.env.WINDIR ?? "C:\\Windows";
const FRAMEWORK_DIR = join(WINDOWS, "Microsoft.NET", "Framework64", "v4.0.30319");
const BUILD_VERSION = `${xcordVersion()}@${gitHash}`;
const RUNTIME_FILES = ["patcher.js", "preload.js", "renderer.js", "renderer.css"];

/** @param {string} path */
function sha256(path) {
    return createHash("sha256").update(readFileSync(path)).digest("hex");
}

for (const dir of [OUT_DIR, RELEASE_DIR]) {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
}

for (const name of RUNTIME_FILES)
    copyFileSync(join(DIST, name), join(RELEASE_DIR, name));
writeFileSync(join(RELEASE_DIR, "version.txt"), BUILD_VERSION);

// The installer carries the same files as the updates.
const names = [...RUNTIME_FILES, "version.txt"];
const files = names.map(name => ({ name, dest: `dist/${name}`, sha256: sha256(join(RELEASE_DIR, name)) }));
writeFileSync(join(RELEASE_DIR, "manifest.json"), JSON.stringify({ version: BUILD_VERSION, files }, null, 4) + "\n");

const work = mkdtempSync(join(tmpdir(), "xcord-installer-"));
const zip = join(work, "package.zip");
execFileSync(join(WINDOWS, "System32", "tar.exe"), ["-a", "-cf", zip, "-C", RELEASE_DIR, ...names]);

// An .ico file is a small header in front of the PNG.
const logo = join(ROOT, "browser", "icon.png");
const png = readFileSync(logo);
const header = Buffer.alloc(22);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(1, 4);
header.writeUInt8(png.readUInt32BE(16) % 256, 6);
header.writeUInt8(png.readUInt32BE(20) % 256, 7);
header.writeUInt16LE(1, 10);
header.writeUInt16LE(32, 12);
header.writeUInt32LE(png.length, 14);
header.writeUInt32LE(header.length, 18);
const icon = join(work, "icon.ico");
writeFileSync(icon, Buffer.concat([header, png]));

// Sharp text on any screen, and no administrator question.
const manifest = join(work, "app.manifest");
writeFileSync(manifest, `<?xml version="1.0" encoding="utf-8"?>
<assembly manifestVersion="1.0" xmlns="urn:schemas-microsoft-com:asm.v1">
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges><requestedExecutionLevel level="asInvoker" uiAccess="false"/></requestedPrivileges></security></trustInfo>
  <compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1"><application><supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/></application></compatibility>
  <application xmlns="urn:schemas-microsoft-com:asm.v3"><windowsSettings><dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true</dpiAware></windowsSettings></application>
</assembly>`);

execFileSync(join(FRAMEWORK_DIR, "csc.exe"), [
    "/nologo",
    "/codepage:65001",
    "/target:winexe",
    "/optimize+",
    `/out:${OUTPUT_EXE}`,
    `/win32icon:${icon}`,
    `/win32manifest:${manifest}`,
    `/resource:${zip},package`,
    `/resource:${logo},logo`,
    `/resource:${join(ROOT, "scripts", "xcord-installer.xaml")},window`,
    ...["System.dll", "System.Core.dll", "System.Xaml.dll", "System.IO.Compression.dll", "Microsoft.CSharp.dll", "WPF/WindowsBase.dll", "WPF/PresentationCore.dll", "WPF/PresentationFramework.dll"].map(name => `/reference:${join(FRAMEWORK_DIR, name)}`),
    join(ROOT, "scripts", "xcord-installer.cs")
], { stdio: "inherit" });

rmSync(work, { recursive: true });
console.log(`[Vyx] ${BUILD_VERSION}`);
console.log(`[Vyx] Installer: ${OUTPUT_EXE} (sha256 ${sha256(OUTPUT_EXE)})`);
console.log(`[Vyx] Updates: ${RELEASE_DIR}`);
