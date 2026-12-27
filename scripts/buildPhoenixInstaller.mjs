// Builds everything to publish xCord Phoenix by hand, in dist/github:
//   Installer-xCord.exe           the installer, for a GitHub release or to give to someone
//   release/phoenix.zip + .txt    what an installed xCord downloads to update itself
//   README.md                     its installation part follows this installer
// Run `pnpm buildWeb` first so dist/chromium-unpacked is fresh.
// Needs nothing but Windows on the other PC, and carries no path of this one.

import { execFileSync } from "child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { homedir, tmpdir } from "os";
import { join } from "path";

import { xcordVersion } from "./utils.mjs";

const root = join(import.meta.dirname, "..");
const extension = join(root, "dist", "chromium-unpacked");
if (!existsSync(extension)) throw new Error("dist/chromium-unpacked is missing: run pnpm buildWeb first");

// Its own folder: other flags than buildPhoenix.mjs, which would rebuild everything each time.
const cargoTarget = process.env.CARGO_TARGET_DIR ?? join(root, "phoenix", "target", "installer");
execFileSync("cargo", ["build", "--release", "--manifest-path", join(root, "phoenix", "Cargo.toml"), "--target-dir", cargoTarget], {
    stdio: "inherit",
    env: { ...process.env, RUSTFLAGS: `-C target-feature=+crt-static --remap-path-prefix=${homedir()}=.` }
});

const work = mkdtempSync(join(tmpdir(), "xcord-installer-"));
const files = join(work, "files");
mkdirSync(files);
cpSync(join(cargoTarget, "release", "xcord-phoenix.exe"), join(files, "xcord-phoenix.exe"));
cpSync(extension, join(files, "extension"), { recursive: true });
writeFileSync(join(files, "version.txt"), xcordVersion());

const github = join(root, "dist", "github");
rmSync(github, { recursive: true, force: true });
mkdirSync(join(github, "release"), { recursive: true });

// The same package for the installer and for the updates (see phoenix/src/update.rs).
const zip = join(github, "release", "phoenix.zip");
execFileSync(join(process.env.WINDIR, "System32", "tar.exe"), ["-a", "-cf", zip, "-C", files, "extension", "xcord-phoenix.exe", "version.txt"]);
writeFileSync(join(github, "release", "phoenix.txt"), xcordVersion());
cpSync(join(root, "README.md"), join(github, "README.md"));

// An .ico file is a small header in front of the PNG.
const logo = join(root, "browser", "icon.png");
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

const out = join(github, "Installer-xCord.exe");
const framework = join(process.env.WINDIR, "Microsoft.NET", "Framework64", "v4.0.30319");
execFileSync(join(framework, "csc.exe"), [
    "/nologo",
    "/codepage:65001",
    "/target:winexe",
    "/optimize+",
    `/out:${out}`,
    `/win32icon:${icon}`,
    `/win32manifest:${manifest}`,
    `/resource:${zip},package`,
    `/resource:${logo},logo`,
    ...["System.dll", "System.Core.dll", "System.Drawing.dll", "System.Windows.Forms.dll", "System.IO.Compression.dll", "Microsoft.CSharp.dll"].map(name => `/reference:${join(framework, name)}`),
    join(root, "scripts", "phoenix-installer.cs")
], { stdio: "inherit" });

rmSync(work, { recursive: true });
console.log(`xCord Phoenix ${xcordVersion()} ready to publish in ${github}`);
