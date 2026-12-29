#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod assistant;
mod health;
use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use rusqlite::Connection;
use serde::Deserialize;
use std::{
    collections::HashMap,
    io::{Read, Write},
    sync::Mutex,
    thread,
};
use tauri::{ipc::Channel, Manager, State};

type Result<T> = std::result::Result<T, String>;
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
struct Session {
    master_socket: Option<health::Master>,
    master: Box<dyn MasterPty + Send>,
    writer: std::sync::mpsc::Sender<String>,
    killer: Box<dyn ChildKiller + Send + Sync>,
}
impl Drop for Session {
    fn drop(&mut self) {
        let _ = self.killer.kill();
    }
}
type Sessions = Mutex<HashMap<String, Session>>;
#[derive(Deserialize, Default, Clone, PartialEq)]
#[serde(default)]
struct Host {
    address: String,
    user: String,
    port: String,
    key: String,
    jump: String,
    auth: String,
    forward: String,
}
fn valid(s: &str) -> bool {
    !s.starts_with('-')
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || "._-:@[],+".contains(c))
}
fn arguments(h: Host) -> Result<Vec<String>> {
    if h.address.is_empty() || ![&h.address, &h.user, &h.jump].iter().all(|s| valid(s)) {
        return Err("Check hostname, username and jump host".into());
    }
    let mut a = vec![
        "-o".into(),
        "ServerAliveInterval=30".into(),
        "-o".into(),
        "ServerAliveCountMax=3".into(),
    ];
    if !h.port.is_empty() {
        if !matches!(h.port.parse::<u16>(), Ok(1..)) {
            return Err("Invalid SSH port".into());
        }
        a.extend(["-p".into(), h.port]);
    }
    if !h.user.is_empty() {
        a.extend(["-l".into(), h.user]);
    }
    if !h.jump.is_empty() {
        a.extend(["-J".into(), h.jump]);
    }
    match h.auth.as_str() {
        "key" => {
            if h.key.trim().is_empty() {
                return Err("Select a private key".into());
            }
            a.extend(["-o".into(), "IdentitiesOnly=yes".into(), "-i".into(), h.key]);
        }
        "password" => a.extend([
            "-o".into(),
            "PreferredAuthentications=keyboard-interactive,password".into(),
        ]),
        "agent" => a.extend(["-o".into(), "PreferredAuthentications=publickey".into()]),
        _ => (),
    }
    if !h.forward.is_empty() {
        let parts: Vec<_> = h.forward.split(':').collect();
        if parts.len() != 3
            || !valid(parts[1])
            || parts[1].is_empty()
            || ![parts[0], parts[2]]
                .iter()
                .all(|s| matches!(s.parse::<u16>(), Ok(1..)))
        {
            return Err("Use localPort:host:remotePort for forwarding".into());
        }
        a.extend([
            "-o".into(),
            "ExitOnForwardFailure=yes".into(),
            "-L".into(),
            format!("127.0.0.1:{}", h.forward),
        ]);
    }
    a.extend(["--".into(), h.address]);
    Ok(a)
}
fn size(cols: u16, rows: u16) -> PtySize {
    PtySize {
        cols: cols.max(2),
        rows: rows.max(1),
        ..Default::default()
    }
}
#[tauri::command]
fn start(
    s: State<Sessions>,
    app: tauri::AppHandle,
    id: String,
    host: Option<Host>,
    remote: Option<String>,
    cols: u16,
    rows: u16,
    output: Channel<Vec<u8>>,
    exit: Channel<u32>,
) -> Result<()> {
    if remote.is_some() && host.is_none() {
        return Err("Commands require an SSH destination".into());
    }
    #[allow(unused_mut)]
    let mut master_socket = None;
    let mut cmd = if let Some(mut h) = host {
        let mut c = CommandBuilder::new("ssh");
        if let Some(command) = remote {
            if command.trim().is_empty()
                || command.len() > 2048
                || !command.bytes().all(|b| matches!(b, 32..=126))
            {
                return Err("Expected a single printable command".into());
            }
            if let Some(socket) = health::existing(&s, &h) {
                c.args(health::shared_args(&socket, &command));
            } else {
                h.forward.clear();
                c.args([
                    "-T",
                    "-o",
                    "ClearAllForwardings=yes",
                    "-o",
                    "PermitLocalCommand=no",
                    "-o",
                    "RemoteCommand=none",
                ]);
                c.args(arguments(h)?);
                c.arg(command);
            }
        } else {
            #[cfg(unix)]
            {
                let control = health::Master::create(&h)?;
                c.args(["-M", "-o", "ControlPersist=no", "-S"]);
                c.arg(control.socket());
                master_socket = Some(control);
            }
            c.args(arguments(h)?);
        }
        c
    } else {
        CommandBuilder::new_default_prog()
    };
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");
    if let Ok(home) = app.path().home_dir() {
        cmd.cwd(home)
    }
    let pair = native_pty_system().openpty(size(cols, rows)).map_err(err)?;
    let mut reader = pair.master.try_clone_reader().map_err(err)?;
    let mut writer = pair.master.take_writer().map_err(err)?;
    let mut child = pair.slave.spawn_command(cmd).map_err(err)?;
    drop(pair.slave);
    // Keep blocked writes (e.g. a large paste) off the UI thread.
    let (queue, input) = std::sync::mpsc::channel::<String>();
    thread::spawn(move || {
        for data in input {
            if writer.write_all(data.as_bytes()).is_err() {
                break;
            }
        }
    });
    s.lock().unwrap().insert(
        id.clone(),
        Session {
            master_socket,
            master: pair.master,
            writer: queue,
            killer: child.clone_killer(),
        },
    );
    thread::spawn(move || {
        let mut buf = [0; 16384];
        while let Ok(n) = reader.read(&mut buf) {
            if n == 0 || output.send(buf[..n].to_vec()).is_err() {
                break;
            }
        }
        let code = child.wait().map(|x| x.exit_code()).unwrap_or(1);
        app.state::<Sessions>().lock().unwrap().remove(&id);
        let _ = exit.send(code);
    });
    Ok(())
}
#[tauri::command]
fn input(s: State<Sessions>, id: String, data: String) -> Result<()> {
    let mut sessions = s.lock().unwrap();
    if let Some(session) = sessions.get_mut(&id) {
        session.writer.send(data).map_err(err)?
    }
    Ok(())
}
#[tauri::command]
fn resize(s: State<Sessions>, id: String, cols: u16, rows: u16) {
    if let Some(session) = s.lock().unwrap().get(&id) {
        let _ = session.master.resize(size(cols, rows));
    }
}
#[tauri::command]
fn stop(s: State<Sessions>, id: String) {
    s.lock().unwrap().remove(&id);
}
type Db = Mutex<Connection>;
#[tauri::command]
fn load(db: State<Db>) -> Result<String> {
    db.lock()
        .unwrap()
        .query_row("SELECT data FROM library WHERE id=1", [], |r| r.get(0))
        .map_err(err)
}
#[tauri::command]
fn save(db: State<Db>, data: String) -> Result<()> {
    db.lock()
        .unwrap()
        .execute("UPDATE library SET data=? WHERE id=1", [data])
        .map_err(err)?;
    Ok(())
}
#[tauri::command]
fn aliases(app: tauri::AppHandle) -> Result<Vec<String>> {
    let path = app.path().home_dir().map_err(err)?.join(".ssh/config");
    let text = std::fs::read_to_string(&path).map_err(|e| format!("{} — {}", path.display(), e))?;
    Ok(parse_aliases(&text))
}
fn parse_aliases(text: &str) -> Vec<String> {
    let mut names = vec![];
    for line in text.lines() {
        let mut words = line
            .split('#')
            .next()
            .unwrap()
            .split(|c: char| c.is_whitespace() || c == '=')
            .filter(|s| !s.is_empty());
        if words.next().is_some_and(|s| s.eq_ignore_ascii_case("Host")) {
            for name in words {
                let name = name.trim_matches('"');
                if valid(name) && !name.is_empty() {
                    names.push(name.to_string())
                }
            }
        }
    }
    names.sort();
    names.dedup();
    names
}
#[tauri::command]
async fn pick(kind: String, data: Option<String>) -> Result<Option<String>> {
    let dialog = rfd::AsyncFileDialog::new();
    if kind == "export" {
        if let Some(f) = dialog.set_file_name("relay.json").save_file().await {
            std::fs::write(f.path(), data.unwrap_or_default()).map_err(err)?;
        }
        return Ok(None);
    }
    let Some(f) = dialog.pick_file().await else {
        return Ok(None);
    };
    if kind == "key" {
        return Ok(Some(f.path().to_string_lossy().into_owned()));
    }
    std::fs::read_to_string(f.path()).map(Some).map_err(err)
}
fn setup(app: &mut tauri::App) -> std::result::Result<(), Box<dyn std::error::Error>> {
    let dir = app.path().app_data_dir()?;
    std::fs::create_dir_all(&dir)?;
    let db = Connection::open(dir.join("relay.sqlite"))?;
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS library(id INTEGER PRIMARY KEY,data TEXT NOT NULL);
                      INSERT OR IGNORE INTO library VALUES(1,'{}');",
    )?;
    app.manage(Mutex::new(db));
    let menu = tauri::menu::MenuBuilder::new(app)
        .text("show", "Show Relay")
        .text("hide", "Hide Relay")
        .separator()
        .text("quit", "Quit Relay")
        .build()?;
    if let Err(error) = tauri::tray::TrayIconBuilder::new()
        .icon(app.default_window_icon().unwrap().clone())
        .menu(&menu)
        .on_menu_event(|app, event| {
            if let Some(w) = app.get_webview_window("main") {
                match event.id().as_ref() {
                    "show" => {
                        let _ = w.show();
                        let _ = w.unminimize();
                        let _ = w.set_focus();
                    }
                    "hide" => {
                        let _ = w.hide();
                    }
                    "quit" => app.exit(0),
                    _ => (),
                }
            }
        })
        .build(app)
    {
        eprintln!("Tray unavailable: {error}");
    }
    Ok(())
}
fn main() {
    tauri::Builder::default()
        .manage(Sessions::default())
        .manage(assistant::Credentials::default())
        .setup(setup)
        .invoke_handler(tauri::generate_handler![
            start,
            input,
            resize,
            stop,
            load,
            save,
            aliases,
            pick,
            assistant::credential,
            health::health,
            assistant::ask
        ])
        .run(tauri::generate_context!())
        .expect("Relay failed to start");
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn aliases_ignore_patterns_and_duplicates() {
        assert_eq!(
            parse_aliases("Host api db # note\n host=db\nHost * !host dev?\nHostName actual"),
            vec!["api", "db"]
        );
    }
    #[test]
    fn invalid_ports() {
        for port in ["0", "-1", "65536", "1 foo"] {
            assert!(arguments(Host {
                address: "db".into(),
                port: port.into(),
                ..Default::default()
            })
            .is_err());
        }
    }
    #[test]
    fn respects_config_defaults() {
        let args = arguments(Host {
            address: "alias".into(),
            ..Default::default()
        })
        .unwrap();
        assert!(!args.iter().any(|s| s == "-p" || s == "-l"));
        assert_eq!(args.last().unwrap(), "alias");
    }
    #[test]
    fn ssh_args() {
        let mut h = Host {
            address: "-oProxyCommand=bad".into(),
            ..Default::default()
        };
        assert!(arguments(h).is_err());
        h = Host {
            address: "db".into(),
            auth: "key".into(),
            key: "/keys/my key".into(),
            forward: "8000:localhost:80".into(),
            jump: "me@jump:22".into(),
            ..Default::default()
        };
        let args = arguments(h).unwrap();
        assert!(args.contains(&"/keys/my key".to_string()));
        assert!(args.contains(&"127.0.0.1:8000:localhost:80".to_string()));
        assert!(args.contains(&"me@jump:22".to_string()));
    }
}
