// What the window remembers between two runs, and the few things asked of Windows.

use std::ffi::c_void;
use std::fs;
use std::path::Path;
use std::time::Duration;

use crate::update::system_tool;

pub const RESTARTED: &str = "--restarted";
pub const HIDDEN: &str = "--hidden";

#[link(name = "kernel32")]
unsafe extern "system" {
    fn CreateEventW(attributes: *const c_void, manual_reset: i32, initial: i32, name: *const u16) -> *mut c_void;
    fn SetEvent(event: *mut c_void) -> i32;
    fn WaitForSingleObject(object: *mut c_void, milliseconds: u32) -> u32;
    fn CloseHandle(object: *mut c_void) -> i32;
}
const ERROR_ALREADY_EXISTS: i32 = 183;

/// Held by the one running xCord. Later launches only wake it up.
pub struct Instance(*mut c_void);
unsafe impl Send for Instance {}

impl Instance {
    /// None when xCord already runs: its window has been asked to show.
    /// `wait` is for a restart, where the previous run is still closing.
    pub fn claim(base: &Path, wait: bool) -> Option<Self> {
        // Named after the data folder: what must not be shared is the profile.
        let id: String = base.to_string_lossy().to_lowercase().chars().map(|c| if c.is_alphanumeric() { c } else { '_' }).collect();
        let name: Vec<u16> = format!("Local\\xcord-phoenix-{id}").encode_utf16().take(250).chain([0]).collect();
        for _ in 0..60 {
            // SAFETY: `name` is a NUL-terminated string that outlives the call.
            let event = unsafe { CreateEventW(std::ptr::null(), 0, 0, name.as_ptr()) };
            let exists = std::io::Error::last_os_error().raw_os_error() == Some(ERROR_ALREADY_EXISTS);
            if event.is_null() || !exists {
                return Some(Self(event));
            }
            // SAFETY: `event` is the valid handle just returned, closed once.
            unsafe {
                if !wait {
                    SetEvent(event);
                }
                CloseHandle(event);
            }
            if !wait {
                return None;
            }
            std::thread::sleep(Duration::from_millis(250));
        }
        None
    }

    /// Blocks until another launch asks for the window. False if that cannot work.
    pub fn wait_for_launch(&self) -> bool {
        // SAFETY: the handle is never closed while this Instance exists.
        !self.0.is_null() && unsafe { WaitForSingleObject(self.0, u32::MAX) } == 0
    }
}

/// window.txt: x, y, width, height, maximized, always on top, then the last page.
#[derive(Clone, PartialEq)]
pub struct State {
    pub place: Option<(i32, i32, u32, u32)>,
    pub maximized: bool,
    pub on_top: bool,
    pub page: Option<String>,
}

impl State {
    pub fn parse(text: &str) -> Self {
        let mut lines = text.lines();
        let mut number = || lines.next().and_then(|l| l.trim().parse::<i32>().ok());
        let (x, y, w, h) = (number(), number(), number(), number());
        let (maximized, on_top) = (number() == Some(1), number() == Some(1));
        let place = match (x, y, w, h) {
            (Some(x), Some(y), Some(w), Some(h)) if w >= 200 && h >= 200 => Some((x, y, w as u32, h as u32)),
            _ => None,
        };
        Self { place, maximized, on_top, page: lines.next().filter(|url| is_channel(url)).map(str::to_string) }
    }

    fn text(&self) -> String {
        let (x, y, w, h) = self.place.unwrap_or_default();
        format!("{x}\n{y}\n{w}\n{h}\n{}\n{}\n{}\n", self.maximized as u8, self.on_top as u8, self.page.as_deref().unwrap_or(""))
    }

    pub fn load(base: &Path) -> Self {
        Self::parse(&fs::read_to_string(base.join("window.txt")).unwrap_or_default())
    }

    pub fn save(&self, base: &Path) {
        let _ = fs::write(base.join("window.txt"), self.text());
    }
}

/// Only pages of this shape are reopened at startup.
pub fn is_channel(url: &str) -> bool {
    url.strip_prefix("https://discord.com/channels/")
        .is_some_and(|path| path.len() < 100 && path.chars().all(|c| c.is_ascii_alphanumeric() || c == '/' || c == '@'))
}

const RUN_KEY: &str = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const RUN_NAME: &str = "xCord Phoenix";

pub fn starts_with_windows() -> bool {
    system_tool("reg.exe").args(["query", RUN_KEY, "/v", RUN_NAME]).output().is_ok_and(|out| out.status.success())
}

pub fn set_starts_with_windows(on: bool) {
    let mut reg = system_tool("reg.exe");
    if on {
        let Ok(exe) = std::env::current_exe() else { return };
        reg.args(["add", RUN_KEY, "/f", "/v", RUN_NAME, "/t", "REG_SZ", "/d"]).arg(format!("\"{}\" {HIDDEN}", exe.display()));
    } else {
        reg.args(["delete", RUN_KEY, "/f", "/v", RUN_NAME]);
    }
    let _ = reg.output();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn state_round_trip() {
        let state = State { place: Some((-1200, 40, 1280, 760)), maximized: true, on_top: false, page: Some("https://discord.com/channels/@me/123".into()) };
        assert!(State::parse(&state.text()) == state);
    }

    #[test]
    fn bad_state_is_ignored() {
        for text in ["", "a\nb", "0\n0\n5\n5\n0\n0\n", "0\n0\n0\n0\n0\n0\nhttps://evil.example/channels/1"] {
            let state = State::parse(text);
            assert!(state.place.is_none() && state.page.is_none());
        }
        assert!(!is_channel("https://discord.com/channels/1?x=y"));
        assert!(!is_channel("https://discord.com/login"));
    }
}
