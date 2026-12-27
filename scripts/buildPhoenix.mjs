// Builds xCord Phoenix (the light WebView2 shell in ./phoenix), packs it for the updater, and installs it:
//   dist/release/phoenix.zip + phoenix.txt      what an installed Phoenix downloads to update itself
//   %LOCALAPPDATA%\xCord\xcord-phoenix.exe
//   %LOCALAPPDATA%\xCord\phoenix\extensions\xcord\   (dist/chromium-unpacked)
// Run `pnpm buildWeb` first so dist/chromium-unpacked is fresh (pnpm buildPhoenix does it).
// --pack-only skips the install.

import { execFileSync } from "child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "fs";
import { join } from "path";

import { xcordVersion } from "./utils.mjs";

const root = join(import.meta.dirname, "..");
const extSrc = join(root, "dist", "chromium-unpacked");
if (!existsSync(extSrc)) throw new Error("dist/chromium-unpacked is missing: run pnpm buildWeb first");

execFileSync("cargo", ["build", "--release", "--manifest-path", join(root, "phoenix", "Cargo.toml")], { stdio: "inherit" });
const exe = join(root, "phoenix", "target", "release", "xcord-phoenix.exe");

const pack = join(root, "dist", "phoenix");
const release = join(root, "dist", "release");
rmSync(pack, { recursive: true, force: true });
mkdirSync(pack, { recursive: true });
mkdirSync(release, { recursive: true });
cpSync(extSrc, join(pack, "extension"), { recursive: true });
copyFileSync(exe, join(pack, "xcord-phoenix.exe"));
writeFileSync(join(pack, "version.txt"), xcordVersion());
// Windows' own tar, which writes zip files; the one from Git does not.
execFileSync(join(process.env.WINDIR, "System32", "tar.exe"), ["-a", "-cf", join(release, "phoenix.zip"), "-C", pack, "extension", "xcord-phoenix.exe", "version.txt"]);
writeFileSync(join(release, "phoenix.txt"), xcordVersion());
console.log(`xCord Phoenix ${xcordVersion()} packed in ${release}`);

if (!process.argv.includes("--pack-only")) {
    const target = join(process.env.LOCALAPPDATA, "xCord");
    const extDest = join(target, "phoenix", "extensions", "xcord");
    rmSync(extDest, { recursive: true, force: true });
    mkdirSync(extDest, { recursive: true });
    cpSync(extSrc, extDest, { recursive: true });
    copyFileSync(exe, join(target, "xcord-phoenix.exe"));
    console.log(`xCord Phoenix installed in ${target}`);
}
