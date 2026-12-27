/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { execFileSync } from "child_process";
import { createHash } from "crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join, relative, sep } from "path";
import { fileURLToPath } from "url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = "morveuxfr/xcord";
const TAG = "v1.15.19-xCord";
const GH_CANDIDATE = "C:\\Program Files\\GitHub CLI\\gh.exe";
const GH = existsSync(GH_CANDIDATE) ? GH_CANDIDATE : "gh";
const RELEASE_DIR = join(ROOT, "dist", "release");
const ASSET = join(ROOT, "dist", "xcord-installer", "xCord-Installer.exe");

const gh = (args, options = {}) => execFileSync(GH, args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...options });

function listNames(path) {
    const output = gh(["api", `repos/${REPO}/contents/${path}`, "--jq", ".[].name"]);
    return output.split(/\r?\n/).map(name => name.trim()).filter(Boolean);
}

function tryListNames(path) {
    try {
        return listNames(path);
    } catch {
        return [];
    }
}

function uploadContent(localPath, repoPath, existingNames) {
    const body = {
        message: "publish xcord update",
        content: readFileSync(localPath).toString("base64"),
        branch: "main"
    };

    const name = repoPath.split("/").pop();
    if (existingNames.includes(name))
        body.sha = gh(["api", `repos/${REPO}/contents/${repoPath}`, "--jq", ".sha"]).trim();

    const result = gh(["api", "--method", "PUT", `repos/${REPO}/contents/${repoPath}`, "--input", "-", "--jq", ".content.name"], {
        input: JSON.stringify(body)
    });
    console.log(result.trim());
}

function updateAnnouncements(version) {
    const path = join(ROOT, "announcements.json");
    let data;
    try {
        data = JSON.parse(readFileSync(path, "utf8"));
    } catch {
        data = { version: 1, messages: [] };
    }

    if (!Array.isArray(data.messages)) data.messages = [];
    data.messages = data.messages.filter(item => !String(item?.id ?? "").startsWith("xcord-update-"));
    data.messages.unshift({
        id: `xcord-update-${version}`,
        title: "xCord update",
        body: `Nouvelle mise à jour ${version} disponible. Ouvre Paramètres > Mises à jour et clique sur Installer : aucune réinstallation n'est nécessaire.`,
        buttonText: "OK"
    });

    writeFileSync(path, JSON.stringify(data, null, 4) + "\n", "utf8");
}

function listSourceFiles() {
    const roots = ["src", "scripts", "browser", "packages", "assets", "phoenix", "native", ".github"];
    const rootFiles = [
        ".editorconfig", ".gitattributes", ".gitignore", ".oxlintrc.json",
        "README.md", "LICENSE", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", "tsconfig.json",
        "announcements.json", "xcord-users.json"
    ];
    const files = rootFiles.filter(name => existsSync(join(ROOT, name)));

    const walk = dir => {
        if (!existsSync(dir)) return;
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            if (entry.name === "node_modules" || entry.name === "dist" || entry.name === "target") continue;
            const path = join(dir, entry.name);
            if (entry.isDirectory()) walk(path);
            else if (entry.isFile()) files.push(path);
        }
    };
    for (const root of roots) walk(join(ROOT, root));

    return [...new Set(files)].map(path => relative(ROOT, path).split(sep).join("/"));
}

const TREE_CHUNK = 40;

function sleep(ms) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// GitHub answers these endpoints with the odd 500, and a publish that dies halfway
// leaves the mirror behind, so give every write a few goes.
function retry(label, action, attempts = 4) {
    for (let attempt = 1; ; attempt++) {
        try {
            return action();
        } catch (error) {
            if (attempt === attempts) throw error;
            console.log(`[xCord] ${label}: tentative ${attempt}/${attempts} échouée, nouvel essai`);
            sleep(attempt * 2000);
        }
    }
}

function gitBlobSha(content) {
    return createHash("sha1")
        .update(Buffer.concat([Buffer.from(`blob ${content.length}\0`), content]))
        .digest("hex");
}

function remoteBlobs(treeSha) {
    const json = gh([
        "api", `repos/${REPO}/git/trees/${treeSha}?recursive=1`,
        "--jq", '[.tree[] | select(.type == "blob") | {path, sha}]'
    ]);

    return new Map(JSON.parse(json).map(entry => [entry.path, entry.sha]));
}

function pushSource(version) {
    const paths = listSourceFiles();
    const ref = gh(["api", `repos/${REPO}/branches/main`, "--jq", ".commit.sha"]).trim();
    const baseTree = gh(["api", `repos/${REPO}/git/commits/${ref}`, "--jq", ".tree.sha"]).trim();
    const published = remoteBlobs(baseTree);

    // Only send what actually differs: a git blob sha is computable locally, so an
    // unchanged file costs nothing instead of a round trip.
    const changed = [];
    for (const path of paths) {
        const content = readFileSync(join(ROOT, path));
        if (published.get(path) === gitBlobSha(content)) continue;
        changed.push({ path, content });
    }

    if (!changed.length) {
        console.log("[xCord] Source déjà à jour");
        return;
    }

    console.log(`[xCord] ${changed.length} fichiers modifiés sur ${paths.length}`);

    const entries = changed.map(({ path, content }, index) => {
        const sha = retry(`blob ${path}`, () => gh(
            ["api", "--method", "POST", `repos/${REPO}/git/blobs`, "--input", "-", "--jq", ".sha"],
            { input: JSON.stringify({ content: content.toString("base64"), encoding: "base64" }) }
        ).trim());

        if ((index + 1) % 25 === 0) console.log(`[xCord] Blobs ${index + 1}/${changed.length}`);
        return { path, mode: "100644", type: "blob", sha };
    });

    let tree = baseTree;
    for (let index = 0; index < entries.length; index += TREE_CHUNK) {
        const chunk = entries.slice(index, index + TREE_CHUNK);
        tree = retry("arbre", () => gh(
            ["api", "--method", "POST", `repos/${REPO}/git/trees`, "--input", "-", "--jq", ".sha"],
            { input: JSON.stringify({ base_tree: tree, tree: chunk }) }
        ).trim());
    }

    const commit = retry("commit", () => gh(
        ["api", "--method", "POST", `repos/${REPO}/git/commits`, "--input", "-", "--jq", ".sha"],
        { input: JSON.stringify({ message: `publish xcord source ${version}`, parents: [ref], tree }) }
    ).trim());

    retry("ref", () => gh(
        ["api", "--method", "PATCH", `repos/${REPO}/git/refs/heads/main`, "--input", "-", "--jq", ".object.sha"],
        { input: JSON.stringify({ sha: commit, force: false }) }
    ));

    console.log(`[xCord] Source publiée: ${changed.length} fichiers mis à jour`);
}

async function replaceReleaseAsset(token, releaseId) {
    const assetsJson = gh(["api", `repos/${REPO}/releases/${releaseId}/assets`, "--jq", "[.[] | {id: .id, name: .name}]"]);
    const assets = JSON.parse(assetsJson);

    for (const asset of assets) {
        if (asset.name !== "xCord-Installer.exe") continue;
        gh(["api", "--method", "DELETE", `repos/${REPO}/releases/assets/${asset.id}`]);
    }

    const bytes = readFileSync(ASSET);
    const headers = {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "xCord-Publish",
        "Content-Type": "application/octet-stream"
    };

    const response = await fetch(`https://uploads.github.com/repos/${REPO}/releases/${releaseId}/assets?name=xCord-Installer.exe`, {
        method: "POST",
        headers,
        body: bytes
    });
    if (!response.ok)
        throw new Error(`Asset upload failed: ${response.status} ${await response.text()}`);

    const uploaded = await response.json();
    const verify = await fetch(`https://api.github.com/repos/${REPO}/releases/assets/${uploaded.id}`, {
        headers: { ...headers, Accept: "application/octet-stream", "User-Agent": "xCord-Verify" }
    });
    if (!verify.ok)
        throw new Error(`Asset verify failed: ${verify.status}`);

    const remoteHash = createHash("sha256").update(Buffer.from(await verify.arrayBuffer())).digest("hex");
    const localHash = createHash("sha256").update(bytes).digest("hex");
    if (remoteHash !== localHash)
        throw new Error(`Asset hash mismatch: ${remoteHash} != ${localHash}`);

    return { name: uploaded.name, sha256: remoteHash };
}

const SOURCE_ONLY = process.argv.includes("--source-only");

if (SOURCE_ONLY) {
    const manifest = JSON.parse(readFileSync(join(RELEASE_DIR, "manifest.json"), "utf8"));
    console.log("[xCord] Publishing source only...");
    pushSource(manifest.version);
    console.log(`[xCord] Published source for ${manifest.version}`);
    process.exit(0);
}

console.log("[xCord] Building installer...");
execFileSync("cmd.exe", ["/c", "npx.cmd --yes pnpm@12.15.0 buildInstaller"], { cwd: ROOT, stdio: "inherit" });

// After the installer, which empties the release folder.
console.log("[xCord] Building Phoenix...");
execFileSync("cmd.exe", ["/c", "npx.cmd --yes pnpm@12.15.0 buildWeb"], { cwd: ROOT, stdio: "inherit" });
execFileSync(process.execPath, [join(ROOT, "scripts", "buildPhoenix.mjs"), "--pack-only"], { cwd: ROOT, stdio: "inherit" });

const manifest = JSON.parse(readFileSync(join(RELEASE_DIR, "manifest.json"), "utf8"));

console.log("[xCord] Publishing update files...");
updateAnnouncements(manifest.version);
const rootNames = listNames("");
const releaseNames = listNames("release");
uploadContent(join(ROOT, "announcements.json"), "announcements.json", rootNames);
uploadContent(join(ROOT, "xcord-users.json"), "xcord-users.json", rootNames);

const badgeNames = tryListNames("assets/badges");
for (const name of ["owner.svg", "developer.svg", "user.svg"])
    uploadContent(join(ROOT, "assets", "badges", name), `assets/badges/${name}`, badgeNames);

// phoenix.txt announces the package, so it goes last.
for (const name of readdirSync(RELEASE_DIR).sort((a, b) => Number(a === "phoenix.txt") - Number(b === "phoenix.txt")))
    uploadContent(join(RELEASE_DIR, name), `release/${name}`, releaseNames);

console.log("[xCord] Publishing release asset...");
const releaseId = gh(["api", `repos/${REPO}/releases/tags/${TAG}`, "--jq", ".id"]).trim();
const token = gh(["auth", "token"]).trim();
const asset = await replaceReleaseAsset(token, releaseId);

console.log("[xCord] Publishing source...");
pushSource(manifest.version);

console.log(`[xCord] Published ${manifest.version}`);
console.log(`[xCord] Asset ${asset.name} sha256:${asset.sha256}`);
