// Self-update. The package (exe, extension and version.txt in a zip) is downloaded and
// checked while xCord runs, then swapped in on the next start, before anything uses the files.

use std::fs;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

// XCORD_RELEASE_URL is read at build time only, to test against a local server.
const RELEASE_URL: &str = match option_env!("XCORD_RELEASE_URL") {
    Some(url) => url,
    None => "https://raw.githubusercontent.com/morveuxfr/xcord/main/release/",
};
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Runs one of the tools Windows ships in System32.
pub fn system_tool(name: &str) -> Command {
    let windows = std::env::var_os("SystemRoot").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("C:\\Windows"));
    let mut command = Command::new(windows.join("System32").join(name));
    command.creation_flags(CREATE_NO_WINDOW);
    command
}

fn fetch(name: &str, to: &Path) -> bool {
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs());
    system_tool("curl.exe")
        .args(["-fsSL", "--proto-redir", "=https", "--connect-timeout", "15", "--max-time", "300", "-o"])
        .arg(to)
        .arg(format!("{RELEASE_URL}{name}?cb={stamp}"))
        .status()
        .is_ok_and(|status| status.success())
}

fn valid_version(version: &str) -> bool {
    !version.is_empty() && version.len() < 64 && version.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
}

/// Downloads the published package into update\\ready. Changes nothing that is in use.
pub fn download(base: &Path) -> Result<String, &'static str> {
    let update = base.join("update");
    let new = update.join("new");
    let _ = fs::remove_dir_all(&update);
    fs::create_dir_all(&new).map_err(|_| "Impossible d'écrire dans le dossier de xCord.")?;

    let (txt, zip) = (update.join("phoenix.txt"), update.join("phoenix.zip"));
    if !fetch("phoenix.txt", &txt) || !fetch("phoenix.zip", &zip) {
        return Err("Le téléchargement a échoué. Vérifie ta connexion.");
    }
    let version = fs::read_to_string(&txt).unwrap_or_default().trim().to_string();

    let unpacked = system_tool("tar.exe").arg("-xf").arg(&zip).arg("-C").arg(&new).status().is_ok_and(|s| s.success());
    let packed_version = fs::read_to_string(new.join("version.txt")).unwrap_or_default();
    let complete = new.join("xcord-phoenix.exe").is_file() && new.join("extension").join("manifest.json").is_file();
    // Right after a release the two files can come from different versions.
    if !unpacked || !complete || !valid_version(&version) || packed_version.trim() != version {
        return Err("Le fichier de mise à jour est incomplet. Réessaie dans quelques minutes.");
    }

    fs::rename(&new, update.join("ready")).map_err(|_| "Impossible d'écrire dans le dossier de xCord.")?;
    Ok(version)
}

/// The browser processes of the previous run can hold files for a moment.
fn rename_patiently(from: &Path, to: &Path) -> bool {
    (0..20).any(|_| {
        fs::rename(from, to).is_ok() || {
            std::thread::sleep(Duration::from_millis(250));
            false
        }
    })
}

/// Puts `new` in place of `current`, or leaves `current` as it was.
fn swap(new: &Path, current: &Path, old: &Path) -> bool {
    let had_current = current.exists();
    if had_current && !rename_patiently(current, old) {
        return false;
    }
    if rename_patiently(new, current) {
        return true;
    }
    if had_current {
        let _ = fs::rename(old, current);
    }
    false
}

/// Installs a downloaded update. True when it did: the exe on disk is then the new one.
pub fn apply_pending(base: &Path) -> bool {
    let Ok(exe) = std::env::current_exe() else { return false };
    let old_exe = exe.with_extension("exe.old"); // a running exe can be renamed, not deleted
    let _ = fs::remove_file(&old_exe);

    let update = base.join("update");
    let ready = update.join("ready");
    if !ready.is_dir() {
        return false;
    }

    let (extension, old_extension) = (base.join("extensions").join("xcord"), update.join("old-extension"));
    let installed = swap(&ready.join("extension"), &extension, &old_extension) && {
        // The exe can sit on another drive than %LOCALAPPDATA%, where a rename would fail: copy it next to its place first.
        let staged = exe.with_extension("exe.new");
        let done = fs::copy(ready.join("xcord-phoenix.exe"), &staged).is_ok() && swap(&staged, &exe, &old_exe);
        if !done {
            let _ = fs::remove_file(&staged);
            let _ = fs::rename(&extension, update.join("failed-extension"));
            let _ = fs::rename(&old_extension, &extension);
        }
        done
    };
    // Also after a failure, so a bad package is not retried at every start.
    let _ = fs::remove_dir_all(&update);
    installed
}

pub fn start_again() {
    if let Ok(exe) = std::env::current_exe() {
        let _ = Command::new(exe).arg(crate::shell::RESTARTED).spawn();
    }
}
