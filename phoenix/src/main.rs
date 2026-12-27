// xcord-phoenix — a light native Discord shell that runs xCord, in the spirit of
// Discord's own "Phoenix" client: a small native window around WebView2 (the Edge
// engine already on Windows) instead of a full Electron app.
//
// xCord itself is loaded as the unpacked Chromium extension from `pnpm buildWeb`
// (dist/chromium-unpacked), which also strips Discord's CSP so xCord can fetch.
//
// Paths (all under %LOCALAPPDATA%\xCord\phoenix):
//   extensions\xcord\   the xCord extension (copied there by scripts/buildPhoenix.mjs)
//   profile\            WebView2 profile: login, cache, settings
//   window.txt          where the window was, and the last channel (see shell.rs)
//   update\             a downloaded update, applied on the next start (see update.rs)
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod shell;
mod update;

use std::path::PathBuf;
use std::time::Duration;

use shell::{Instance, State};
use tao::dpi::{LogicalSize, PhysicalPosition, PhysicalSize};
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder};
use tao::window::{Icon, Window, WindowBuilder};
use tray_icon::menu::{CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem};
use tray_icon::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use webview2_com::Microsoft::Web::WebView2::Win32::*;
use webview2_com::SetPermissionStateCompletedHandler;
use windows_core::{Interface, w};
use wry::{MemoryUsageLevel, NewWindowResponse, WebContext, WebViewBuilder, WebViewBuilderExtWindows, WebViewExtWindows};

const DISCORD_URL: &str = "https://discord.com/app";
const MIN_SIZE: LogicalSize<f64> = LogicalSize::new(940.0, 500.0);
const MINI_SIZE: LogicalSize<f64> = LogicalSize::new(480.0, 640.0);
const LOGO: &[u8] = include_bytes!("../../assets/logo.png");

enum UserEvent {
    OpenDiscord,
    Show,
    Quit,
    /// The page asked for the update, then for the restart that applies it.
    Update,
    Updated(Result<String, &'static str>),
    Restart,
    ToggleOnTop,
    ToggleMini,
    ToggleAutostart,
    /// The page wants to know the state of the three switches above.
    Report,
    SafeMode,
}

fn base_dir() -> PathBuf {
    let local = std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("."));
    local.join("xCord").join("phoenix")
}

fn is_discord(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://") else {
        // blob: is how the page saves a file (settings backup).
        return url.starts_with("about:") || url.starts_with("blob:https://discord.com/");
    };
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    ["discord.com", "discordapp.com", "discord.gg"]
        .iter()
        .any(|d| host == *d || host.ends_with(&format!(".{d}")))
}

fn open_external(url: &str) {
    if url.starts_with("https://") || url.starts_with("http://") {
        let _ = std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", url])
            .spawn();
    }
}

fn load_logo() -> Option<(Vec<u8>, u32, u32)> {
    let mut decoder = png::Decoder::new(LOGO);
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = decoder.read_info().ok()?;
    let mut buf = vec![0; reader.output_buffer_size()];
    let info = reader.next_frame(&mut buf).ok()?;
    buf.truncate(info.buffer_size());
    let rgba = match info.color_type {
        png::ColorType::Rgba => buf,
        png::ColorType::Rgb => buf.chunks(3).flat_map(|p| [p[0], p[1], p[2], 255]).collect(),
        _ => return None,
    };
    Some((rgba, info.width, info.height))
}

/// Voice and video: Discord gets the microphone and the camera without the browser's own question, which
/// stays unanswered in a hidden window and is refused for good by one wrong click. Discord only, and it
/// still opens them only for a call. An older WebView2 without this function keeps asking.
fn allow_calls(webview: &wry::WebView) {
    let allow = || -> windows_core::Result<()> {
        // SAFETY: plain COM calls on the live webview, from the thread that made it.
        unsafe {
            let profile: ICoreWebView2Profile4 = webview.webview().cast::<ICoreWebView2_13>()?.Profile()?.cast()?;
            for kind in [COREWEBVIEW2_PERMISSION_KIND_MICROPHONE, COREWEBVIEW2_PERMISSION_KIND_CAMERA] {
                let done = SetPermissionStateCompletedHandler::create(Box::new(|_| Ok(())));
                profile.SetPermissionState(kind, w!("https://discord.com"), COREWEBVIEW2_PERMISSION_STATE_ALLOW, &done)?;
            }
        }
        Ok(())
    };
    let _ = allow();
}

fn put(window: &Window, (x, y, w, h): (i32, i32, u32, u32)) {
    window.set_outer_position(PhysicalPosition::new(x, y));
    window.set_inner_size(PhysicalSize::new(w, h));
}

/// A screen may have been unplugged since: the title bar must still be reachable.
fn on_screen(window: &Window, (x, y, w, _): (i32, i32, u32, u32)) -> bool {
    window.available_monitors().any(|monitor| {
        let (at, size) = (monitor.position(), monitor.size());
        x + (w as i32) > at.x + 100 && x < at.x + size.width as i32 - 100 && y > at.y - 20 && y < at.y + size.height as i32 - 60
    })
}

fn main() -> wry::Result<()> {
    let base = base_dir();
    let extensions = base.join("extensions");
    let _ = std::fs::create_dir_all(&extensions);

    let args: Vec<String> = std::env::args().collect();
    let has = |flag: &str| args.iter().any(|arg| arg == flag);
    // Before anything touches the files: an update must not land under a running xCord.
    let Some(instance) = Instance::claim(&base, has(shell::RESTARTED)) else { return Ok(()) };
    let start_hidden = has(shell::HIDDEN);

    // A first run with only the exe has no xCord yet: fetch it like an update.
    if !extensions.join("xcord").join("manifest.json").exists() {
        let _ = update::download(&base);
    }
    if update::apply_pending(&base) {
        update::start_again();
        return Ok(());
    }

    let logo = load_logo();
    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let mut state = State::load(&base);
    let window = WindowBuilder::new()
        .with_title("xCord")
        .with_window_icon(logo.clone().and_then(|(rgba, w, h)| Icon::from_rgba(rgba, w, h).ok()))
        .with_inner_size(LogicalSize::new(1280.0, 760.0))
        .with_min_inner_size(MIN_SIZE)
        .with_always_on_top(state.on_top)
        .with_visible(false)
        .build(&event_loop)
        .expect("failed to create window");

    if let Some(place) = state.place.filter(|place| on_screen(&window, *place)) {
        put(&window, place);
    }
    window.set_maximized(state.maximized && !start_hidden);
    window.set_visible(!start_hidden);

    let proxy = event_loop.create_proxy();
    std::thread::spawn(move || {
        while instance.wait_for_launch() && proxy.send_event(UserEvent::Show).is_ok() {}
        std::mem::forget(instance); // released by Windows when the process ends, not before
    });

    let ipc = event_loop.create_proxy();
    let mut context = WebContext::new(Some(base.join("profile")));
    let webview = WebViewBuilder::new_with_web_context(&mut context)
        // Extensions are added after the first navigation, so start blank and open
        // Discord once xCord is registered (see the proxy below).
        .with_url("about:blank")
        .with_browser_extensions_enabled(true)
        .with_extensions_path(&extensions)
        .with_devtools(true)
        // The page can only ask for these things; what is downloaded, and from where, is fixed here.
        .with_ipc_handler(move |request| {
            if !is_discord(&request.uri().to_string()) {
                return;
            }
            let _ = match request.body().as_str() {
                "xcord:update" => ipc.send_event(UserEvent::Update),
                "xcord:restart" => ipc.send_event(UserEvent::Restart),
                "xcord:top" => ipc.send_event(UserEvent::ToggleOnTop),
                "xcord:mini" => ipc.send_event(UserEvent::ToggleMini),
                "xcord:autostart" => ipc.send_event(UserEvent::ToggleAutostart),
                "xcord:state" => ipc.send_event(UserEvent::Report),
                _ => Ok(()),
            };
        })
        .with_navigation_handler(|url| {
            if is_discord(&url) {
                return true;
            }
            open_external(&url);
            false
        })
        .with_new_window_req_handler(|url, _| {
            open_external(&url);
            NewWindowResponse::Deny
        })
        .build(&window)?;
    allow_calls(&webview);
    if start_hidden {
        let _ = webview.set_memory_usage_level(MemoryUsageLevel::Low);
    }

    let proxy = event_loop.create_proxy();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(300));
        let _ = proxy.send_event(UserEvent::OpenDiscord);
    });

    // Notification-area icon: left click opens xCord, right click shows Ouvrir / Quitter.
    let open_item = MenuItem::new("Ouvrir xCord", true, None);
    let quit_item = MenuItem::new("Quitter xCord", true, None);
    let top_item = CheckMenuItem::new("Toujours au premier plan", true, state.on_top, None);
    let mini_item = CheckMenuItem::new("Mini-fenêtre", true, false, None);
    let safe_item = MenuItem::new("Relancer sans plugins", true, None);
    let (line, line2) = (PredefinedMenuItem::separator(), PredefinedMenuItem::separator());
    let menu = Menu::with_items(&[&open_item, &line, &top_item, &mini_item, &safe_item, &line2, &quit_item])
        .expect("failed to build tray menu");
    let mut tray = TrayIconBuilder::new()
        .with_tooltip("xCord")
        .with_menu(Box::new(menu))
        .with_menu_on_left_click(false);
    if let Some((rgba, w, h)) = logo {
        if let Ok(icon) = tray_icon::Icon::from_rgba(rgba, w, h) {
            tray = tray.with_icon(icon);
        }
    }
    let mut tray = Some(tray.build().expect("failed to create tray icon"));

    let proxy = event_loop.create_proxy();
    TrayIconEvent::set_event_handler(Some(move |event| {
        if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
            let _ = proxy.send_event(UserEvent::Show);
        }
    }));
    let proxy = event_loop.create_proxy();
    let (open_id, quit_id) = (open_item.id().clone(), quit_item.id().clone());
    let (top_id, mini_id, safe_id) = (top_item.id().clone(), mini_item.id().clone(), safe_item.id().clone());
    MenuEvent::set_event_handler(Some(std::sync::Arc::new(move |event: MenuEvent| {
        if event.id == open_id {
            let _ = proxy.send_event(UserEvent::Show);
        } else if event.id == quit_id {
            let _ = proxy.send_event(UserEvent::Quit);
        } else if event.id == top_id {
            let _ = proxy.send_event(UserEvent::ToggleOnTop);
        } else if event.id == mini_id {
            let _ = proxy.send_event(UserEvent::ToggleMini);
        } else if event.id == safe_id {
            let _ = proxy.send_event(UserEvent::SafeMode);
        }
    })));

    let updates = event_loop.create_proxy();
    let mut updating = false;
    let mut saved = state.clone();
    // The normal size to go back to, while the small window is on.
    let mut mini: Option<(PhysicalSize<u32>, PhysicalPosition<i32>, bool)> = None;
    let mut webview = Some(webview);
    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        let Some(view) = &webview else { return };

        // Losing the focus is also the last thing that happens before Windows shuts down.
        let leaving = matches!(
            event,
            Event::UserEvent(UserEvent::Restart | UserEvent::Quit)
                | Event::WindowEvent { event: WindowEvent::CloseRequested | WindowEvent::Focused(false), .. }
        );
        if leaving {
            if mini.is_none() && window.is_visible() && !window.is_minimized() {
                state.maximized = window.is_maximized();
                if let (false, Ok(at)) = (state.maximized, window.outer_position()) {
                    let size = window.inner_size();
                    state.place = Some((at.x, at.y, size.width, size.height));
                }
            }
            if let Some(url) = view.url().ok().filter(|url| shell::is_channel(url)) {
                state.page = Some(url);
            }
            if state != saved {
                state.save(&base);
                saved = state.clone();
            }
        }
        let report = |on_top: bool, mini: bool| {
            let autostart = shell::starts_with_windows();
            let _ = view.evaluate_script(&format!(
                "window.dispatchEvent(new CustomEvent('xcord-phoenix-state',{{detail:{{onTop:{on_top},mini:{mini},autostart:{autostart}}}}}))"
            ));
        };

        match event {
            Event::UserEvent(UserEvent::Report) => report(state.on_top, mini.is_some()),
            Event::UserEvent(UserEvent::ToggleOnTop) => {
                state.on_top = !state.on_top;
                window.set_always_on_top(state.on_top || mini.is_some());
                top_item.set_checked(state.on_top);
                report(state.on_top, mini.is_some());
            }
            Event::UserEvent(UserEvent::ToggleMini) => {
                if let Some((size, at, maximized)) = mini.take() {
                    window.set_min_inner_size(Some(MIN_SIZE));
                    window.set_inner_size(size);
                    window.set_outer_position(at);
                    window.set_maximized(maximized);
                } else {
                    let maximized = window.is_maximized();
                    window.set_maximized(false);
                    mini = Some((window.inner_size(), window.outer_position().unwrap_or_default(), maximized));
                    window.set_min_inner_size(Some(MINI_SIZE));
                    window.set_inner_size(MINI_SIZE);
                }
                window.set_always_on_top(state.on_top || mini.is_some());
                mini_item.set_checked(mini.is_some());
                report(state.on_top, mini.is_some());
            }
            Event::UserEvent(UserEvent::ToggleAutostart) => {
                shell::set_starts_with_windows(!shell::starts_with_windows());
                report(state.on_top, mini.is_some());
            }
            Event::UserEvent(UserEvent::SafeMode) => {
                let _ = view.evaluate_script("window.dispatchEvent(new Event('xcord-safe-mode'))");
                let _ = updates.send_event(UserEvent::Show);
            }
            Event::UserEvent(UserEvent::Update) if !updating => {
                updating = true;
                let (proxy, base) = (updates.clone(), base.clone());
                std::thread::spawn(move || {
                    let _ = proxy.send_event(UserEvent::Updated(update::download(&base)));
                });
            }
            Event::UserEvent(UserEvent::Updated(result)) => {
                updating = false;
                let detail = match result {
                    Ok(version) => format!("{{ok:true,version:{version:?}}}"),
                    Err(error) => format!("{{ok:false,error:{error:?}}}"),
                };
                let _ = view.evaluate_script(&format!("window.dispatchEvent(new CustomEvent('xcord-phoenix-update',{{detail:{detail}}}))"));
            }
            Event::UserEvent(UserEvent::Restart) => {
                tray.take();
                webview.take(); // let go of the profile and the extension before the next one starts
                update::start_again();
                *control_flow = ControlFlow::Exit;
            }
            Event::UserEvent(UserEvent::OpenDiscord) => {
                let _ = view.load_url(state.page.as_deref().unwrap_or(DISCORD_URL));
            }
            Event::UserEvent(UserEvent::Show) => {
                window.set_visible(true);
                window.set_minimized(false);
                window.set_focus();
                let _ = view.set_memory_usage_level(MemoryUsageLevel::Normal);
            }
            Event::UserEvent(UserEvent::Quit) => {
                tray.take(); // remove the icon now, not on the next mouse-over
                *control_flow = ControlFlow::Exit;
            }
            // Close button: hide in the notification area, like Discord.
            Event::WindowEvent { event: WindowEvent::CloseRequested, .. } => {
                window.set_visible(false);
                let _ = view.set_memory_usage_level(MemoryUsageLevel::Low);
            }
            // Minimised: ask WebView2 to trim its memory, like Phoenix does in the background.
            Event::WindowEvent { event: WindowEvent::Resized(_), .. } => {
                let level = if window.is_minimized() { MemoryUsageLevel::Low } else { MemoryUsageLevel::Normal };
                let _ = view.set_memory_usage_level(level);
            }
            _ => {}
        }
    });
}
