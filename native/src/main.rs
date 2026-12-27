// xcord-native — xCord's native runtime helper, written in Rust.
//
// Replaces the parts of xCord that run outside Discord and used to need another
// runtime (PowerShell for the updater/watcher):
//   --check / --update   manifest check and in-place update of %LOCALAPPDATA%\xCord\dist
//   --watch              logon watcher: applies updates while Discord is closed
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::env;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::thread::sleep;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Deserialize;
use sha2::{Digest, Sha256};
use sysinfo::{ProcessesToUpdate, System};

const RAW_BASE: &str = "https://raw.githubusercontent.com/morveuxfr/xcord/main/release/";
const VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Deserialize)]
struct RemoteFile {
    name: String,
    #[serde(default)]
    dest: String,
    #[serde(default)]
    sha256: Option<String>,
}

#[derive(Deserialize)]
struct Manifest {
    version: String,
    files: Vec<RemoteFile>,
}

struct Options {
    mode: Mode,
    silent: bool,
    once: bool,
    target: PathBuf,
}

enum Mode {
    Help,
    Check,
    Update,
    Watch,
}

fn parse_args(args: &[String]) -> Result<Options, String> {
    let mut options = Options {
        mode: Mode::Help,
        silent: false,
        once: false,
        target: default_target(),
    };

    let mut index = 0;
    while index < args.len() {
        let arg = args[index].as_str();
        match arg {
            "--version" => {
                println!("xcord-native {VERSION}");
                std::process::exit(0);
            }
            "--check" => options.mode = Mode::Check,
            "--update" => options.mode = Mode::Update,
            "--watch" => options.mode = Mode::Watch,
            "--once" => options.once = true,
            "--silent" | "--no-restart" => options.silent = true,
            "--target" => {
                index += 1;
                let value = args.get(index).ok_or("--target needs a folder")?;
                options.target = PathBuf::from(value);
            }
            other if other.starts_with("--target=") => {
                options.target = PathBuf::from(&other["--target=".len()..]);
            }
            "--help" | "-h" | "/?" => options.mode = Mode::Help,
            _ => {}
        }
        index += 1;
    }

    Ok(options)
}

fn default_target() -> PathBuf {
    match env::var_os("LOCALAPPDATA") {
        Some(base) => PathBuf::from(base).join("xCord"),
        None => PathBuf::from("xCord"),
    }
}

fn timestamp() -> String {
    let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
    format!("{}.{:03}", now.as_secs(), now.subsec_millis())
}

fn log(target: &Path, message: &str) {
    let _ = fs::create_dir_all(target);
    if let Ok(mut file) = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(target.join("installer.log"))
    {
        let _ = writeln!(file, "{} [native] {message}", timestamp());
    }
}

fn hex(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        out.push_str(&format!("{byte:02x}"));
    }
    out
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hex(&hasher.finalize())
}

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(30))
        .user_agent("xCord-Updater")
        .build()
}

fn fetch_text(agent: &ureq::Agent, url: &str) -> Result<String, String> {
    let response = agent.get(url).call().map_err(|error| error.to_string())?;
    response.into_string().map_err(|error| error.to_string())
}

fn fetch_bytes(agent: &ureq::Agent, url: &str) -> Result<Vec<u8>, String> {
    let response = agent.get(url).call().map_err(|error| error.to_string())?;
    let mut bytes = Vec::new();
    response
        .into_reader()
        .read_to_end(&mut bytes)
        .map_err(|error| error.to_string())?;
    Ok(bytes)
}

fn safe_name(value: &str) -> bool {
    !value.is_empty()
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-')
}

fn destination(file: &RemoteFile) -> Result<String, String> {
    if !safe_name(&file.name) {
        return Err(format!("Unsafe file name: {}", file.name));
    }
    let dest = if file.dest.is_empty() {
        format!("dist/{}", file.name)
    } else {
        file.dest.clone()
    };
    match dest.strip_prefix("dist/") {
        Some(rest) if safe_name(rest) => Ok(dest),
        _ => Err(format!("Unsafe destination: {dest}")),
    }
}

fn fetch_manifest(agent: &ureq::Agent) -> Result<Manifest, String> {
    let raw = fetch_text(agent, &format!("{RAW_BASE}manifest.json?cb={}", timestamp()))?;
    let manifest: Manifest = serde_json::from_str(&raw).map_err(|error| error.to_string())?;
    if manifest.version.trim().is_empty() || manifest.files.is_empty() {
        return Err("Manifest has no version or files".into());
    }
    Ok(manifest)
}

fn revision(version: &str) -> u64 {
    let Some(start) = version.find("-r") else { return 0 };
    let digits: String = version[start + 2..].chars().take_while(|c| c.is_ascii_digit()).collect();
    digits.parse().unwrap_or(0)
}

fn read_version(target: &Path) -> String {
    fs::read_to_string(target.join("dist").join("version.txt"))
        .map(|value| value.trim().to_string())
        .unwrap_or_default()
}

fn update_needed(target: &Path, manifest: &Manifest) -> Result<bool, String> {
    let local = read_version(target);
    let remote_rev = revision(&manifest.version);
    let local_rev = revision(&local);

    if remote_rev != local_rev {
        return Ok(remote_rev > local_rev);
    }

    for file in &manifest.files {
        let dest = destination(file)?;
        let Some(expected) = file.sha256.as_deref() else { continue };
        let path = target.join(dest.replace('/', std::path::MAIN_SEPARATOR_STR));
        match fs::read(&path) {
            Ok(bytes) if sha256_hex(&bytes) == expected.to_lowercase() => {}
            _ => return Ok(true),
        }
    }

    Ok(false)
}

fn apply_update(target: &Path, manifest: &Manifest, agent: &ureq::Agent) -> Result<(), String> {
    let mut downloads: Vec<(PathBuf, Vec<u8>)> = Vec::new();

    // Tout est téléchargé et vérifié avant de toucher au moindre fichier installé.
    for file in &manifest.files {
        let dest = destination(file)?;
        let url = format!("{RAW_BASE}{}?cb={}", file.name, timestamp());
        let bytes = fetch_bytes(agent, &url)?;
        if let Some(expected) = file.sha256.as_deref() {
            if sha256_hex(&bytes) != expected.to_lowercase() {
                return Err(format!("Hash mismatch: {}", file.name));
            }
        }
        downloads.push((target.join(dest.replace('/', std::path::MAIN_SEPARATOR_STR)), bytes));
    }

    let mut backups: Vec<(PathBuf, Option<Vec<u8>>)> = Vec::new();
    let write_result = (|| -> Result<(), String> {
        for (path, bytes) in &downloads {
            if let Some(parent) = path.parent() {
                fs::create_dir_all(parent).map_err(|error| error.to_string())?;
            }
            let previous = fs::read(path).ok();
            if !backups.iter().any(|(known, _)| known == path) {
                backups.push((path.clone(), previous));
            }
            fs::write(path, bytes).map_err(|error| error.to_string())?;
        }

        let version_path = target.join("dist").join("version.txt");
        if let Some(parent) = version_path.parent() {
            fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }
        backups.push((version_path.clone(), fs::read(&version_path).ok()));
        fs::write(&version_path, &manifest.version).map_err(|error| error.to_string())?;
        Ok(())
    })();

    if let Err(error) = write_result {
        for (path, previous) in backups {
            let _ = match previous {
                Some(bytes) => fs::write(&path, bytes),
                None => fs::remove_file(&path),
            };
        }
        return Err(error);
    }

    Ok(())
}

fn discord_running(system: &mut System) -> bool {
    system.refresh_processes(ProcessesToUpdate::All, true);
    system.processes().values().any(|process| {
        let name = process.name().to_string_lossy().to_lowercase();
        matches!(name.as_str(), "discord.exe" | "discordptb.exe" | "discordcanary.exe")
    })
}

fn run_check(options: &Options) -> i32 {
    let client = agent();
    match fetch_manifest(&client).and_then(|manifest| {
        let needed = update_needed(&options.target, &manifest)?;
        Ok((manifest, needed))
    }) {
        Ok((manifest, needed)) => {
            if needed {
                println!("UPDATE {}", manifest.version);
                2
            } else {
                println!("CURRENT {}", manifest.version);
                0
            }
        }
        Err(error) => {
            eprintln!("SKIP {error}");
            1
        }
    }
}

fn run_update(options: &Options) -> i32 {
    let client = agent();
    let result = fetch_manifest(&client).and_then(|manifest| {
        if !update_needed(&options.target, &manifest)? {
            log(&options.target, &format!("Already up to date: {}", read_version(&options.target)));
            return Ok(false);
        }
        log(&options.target, &format!("Applying update {}", manifest.version));
        apply_update(&options.target, &manifest, &client)?;
        log(&options.target, &format!("Remote update installed: {}", manifest.version));
        Ok(true)
    });

    match result {
        Ok(changed) => {
            if changed && !options.silent {
                println!("UPDATED");
            }
            0
        }
        Err(error) => {
            log(&options.target, &format!("Remote update skipped: {error}"));
            if !options.silent {
                eprintln!("SKIP {error}");
            }
            0
        }
    }
}

fn run_watch(options: &Options) -> ! {
    let client = agent();
    let mut system = System::new_all().ok();
    log(&options.target, "Watcher started");

    loop {
        // Le veilleur n'applique une mise à jour que Discord fermé : les mises à jour
        // d'un client ouvert sont installées depuis Discord par l'utilisateur.
        let applied = match fetch_manifest(&client).and_then(|manifest| {
            let needed = update_needed(&options.target, &manifest)?;
            Ok((manifest, needed))
        }) {
            Ok((manifest, true)) => {
                if system.as_mut().is_some_and(|system| discord_running(system)) {
                    log(&options.target, &format!("Update {} pending: Discord is running", manifest.version));
                    false
                } else {
                    log(&options.target, &format!("Applying update while Discord is closed: {}", manifest.version));
                    match apply_update(&options.target, &manifest, &client) {
                        Ok(()) => {
                            log(&options.target, &format!("Remote update installed: {}", manifest.version));
                            true
                        }
                        Err(error) => {
                            log(&options.target, &format!("Remote update skipped: {error}"));
                            false
                        }
                    }
                }
            }
            Ok((_, false)) => false,
            Err(error) => {
                log(&options.target, &format!("Manifest unavailable: {error}"));
                false
            }
        };

        if options.once {
            std::process::exit(0);
        }
        sleep(Duration::from_secs(if applied { 10 } else { 60 }));
    }
}

fn usage() -> String {
    format!(
        "xcord-native {VERSION}\n\
         Usage:\n  \
         xcord-native --check [--target DIR]\n  \
         xcord-native --update [--silent] [--target DIR]\n  \
         xcord-native --watch [--once] [--target DIR]\n"
    )
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let options = match parse_args(&args) {
        Ok(options) => options,
        Err(error) => {
            eprintln!("{error}");
            std::process::exit(1);
        }
    };

    let code = match options.mode {
        Mode::Help => {
            print!("{}", usage());
            0
        }
        Mode::Check => run_check(&options),
        Mode::Update => run_update(&options),
        Mode::Watch => run_watch(&options),
    };

    std::process::exit(code);
}
