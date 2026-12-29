use crate::{arguments, askpass, err, health, Host, Result, Sessions};
use russh_sftp::{
    client::SftpSession,
    protocol::{FileAttributes, OpenFlags},
};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    path::Path,
    sync::{Arc, Mutex},
    time::Instant,
};
use tauri::{ipc::Channel, Manager, State};
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt},
    process::Command,
    sync::watch,
};

#[derive(Default)]
pub struct Browsers(Mutex<HashMap<String, Arc<Browser>>>);
struct Browser {
    client: tokio::sync::Mutex<Option<SftpSession>>,
    pending: askpass::Pending,
    cancel: watch::Sender<bool>,
    process: Mutex<Option<tokio::process::Child>>,
    helper: Mutex<Option<tokio::task::JoinHandle<()>>>,
}
impl Drop for Browser {
    fn drop(&mut self) {
        if let Some(task) = self.helper.lock().unwrap().take() {
            task.abort()
        }
    }
}
impl Browsers {
    fn get(&self, id: &str) -> Result<Arc<Browser>> {
        self.0
            .lock()
            .unwrap()
            .get(id)
            .cloned()
            .ok_or("SFTP session closed".into())
    }
}
fn ssh_args(mut host: Host, socket: Option<&Path>) -> Result<Vec<String>> {
    let mut args = vec!["-s".into()];
    if let Some(socket) = socket {
        args.extend(health::shared_args(socket, "sftp"));
    } else {
        host.forward.clear();
        args.extend(
            [
                "-T",
                "-o",
                "ClearAllForwardings=yes",
                "-o",
                "ForwardAgent=no",
                "-o",
                "ForwardX11=no",
                "-o",
                "PermitLocalCommand=no",
                "-o",
                "RemoteCommand=none",
                "-o",
                "ControlPath=none",
            ]
            .map(String::from),
        );
        args.extend(arguments(host)?);
        args.push("sftp".into());
    }
    Ok(args)
}

#[tauri::command]
pub async fn sftp_connect(
    app: tauri::AppHandle,
    id: String,
    host: Host,
    prompt: Channel<String>,
) -> Result<String> {
    let socket = health::existing(&app.state::<Sessions>(), &host);
    let args = ssh_args(host, socket.as_deref())?;
    let (cancel, mut closed) = watch::channel(false);
    let browser = Arc::new(Browser {
        client: Default::default(),
        pending: Default::default(),
        cancel,
        process: Default::default(),
        helper: Default::default(),
    });
    let state = app.state::<Browsers>();
    state.0.lock().unwrap().insert(id.clone(), browser.clone());
    let result = tokio::select! {
        _=closed.changed()=>Err("SFTP connection cancelled".into()),
        result=connect(&browser,args,prompt)=>result,
    };
    if result.is_err() {
        state.0.lock().unwrap().remove(&id);
    }
    result
}

async fn connect(browser: &Browser, args: Vec<String>, prompt: Channel<String>) -> Result<String> {
    let mut command = Command::new("ssh");
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    command
        .args(args)
        .kill_on_drop(true)
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    let helper = askpass::configure(&mut command, browser.pending.clone(), prompt).await?;
    *browser.helper.lock().unwrap() = Some(helper);
    let mut child = command
        .spawn()
        .map_err(|e| format!("Cannot start OpenSSH: {e}"))?;
    let mut stderr = child.stderr.take().unwrap();
    let diagnostics = Arc::new(Mutex::new(String::new()));
    let log = diagnostics.clone();
    tokio::spawn(async move {
        let mut buf = [0; 1024];
        while let Ok(n) = stderr.read(&mut buf).await {
            if n == 0 {
                break;
            }
            let mut text = log.lock().unwrap();
            text.push_str(&String::from_utf8_lossy(&buf[..n]));
            if text.len() > 4096 {
                *text = text
                    .chars()
                    .rev()
                    .take(1024)
                    .collect::<Vec<_>>()
                    .into_iter()
                    .rev()
                    .collect()
            }
        }
    });
    let stream = tokio::io::join(child.stdout.take().unwrap(), child.stdin.take().unwrap());
    *browser.process.lock().unwrap() = Some(child);
    let config = russh_sftp::client::Config {
        request_timeout_secs: 120,
        ..Default::default()
    };
    let client = SftpSession::new_with_config(stream, config)
        .await
        .map_err(|e| {
            let message = diagnostics.lock().unwrap();
            if message.is_empty() {
                format!("SFTP handshake failed: {e}")
            } else {
                message.trim().to_string()
            }
        })?;
    client.set_timeout(30);
    let home = client
        .canonicalize(".")
        .await
        .map_err(err)?
        .into_string()
        .map_err(|_| "Unsupported remote path")?;
    if let Some(helper) = browser.helper.lock().unwrap().take() {
        helper.abort()
    }
    *browser.client.lock().await = Some(client);
    Ok(home)
}

#[tauri::command]
pub fn sftp_answer(state: State<Browsers>, id: String, answer: String) -> Result<()> {
    if answer.contains(['\n', '\r', '\0']) {
        return Err("Enter a single line".into());
    }
    let browser = state.get(&id)?;
    let sender = browser
        .pending
        .lock()
        .unwrap()
        .take()
        .ok_or("Prompt expired")?;
    sender.send(answer).map_err(|_| "Prompt expired".into())
}

#[tauri::command]
pub fn sftp_close(state: State<Browsers>, id: String) {
    if let Some(browser) = state.0.lock().unwrap().remove(&id) {
        let _ = browser.cancel.send(true);
        if let Some(mut child) = browser.process.lock().unwrap().take() {
            let _ = child.start_kill();
        }
    }
}

#[derive(Serialize)]
pub struct Entry {
    name: String,
    dir: bool,
    file: bool,
    size: u64,
}
fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name != "."
        && name != ".."
        && !name.contains(['/', '\\', '\0'])
        && Path::new(name).file_name().is_some_and(|n| n == name)
}
#[derive(Serialize)]
pub struct Listing {
    path: String,
    parent: Option<String>,
    entries: Vec<Entry>,
}
fn listing(path: String, parent: Option<String>, mut entries: Vec<Entry>) -> Listing {
    entries.sort_by(|a, b| b.dir.cmp(&a.dir).then_with(|| a.name.cmp(&b.name)));
    Listing {
        path,
        parent,
        entries,
    }
}

#[tauri::command]
pub async fn local_files(app: tauri::AppHandle, path: String) -> Result<Listing> {
    let path = if path.is_empty() {
        app.path().home_dir().map_err(err)?
    } else {
        path.into()
    };
    let path = tokio::fs::canonicalize(path).await.map_err(err)?;
    if path.to_str().is_none() {
        return Err("Unsupported local path".into());
    }
    let mut dir = tokio::fs::read_dir(&path).await.map_err(err)?;
    let mut entries = vec![];
    while let Some(item) = dir.next_entry().await.map_err(err)? {
        let Ok(name) = item.file_name().into_string() else {
            continue;
        };
        let Ok(meta) = tokio::fs::symlink_metadata(item.path()).await else {
            continue;
        };
        if !valid_name(&name) {
            continue;
        }
        entries.push(Entry {
            name,
            dir: meta.is_dir(),
            file: meta.is_file(),
            size: meta.len(),
        });
    }
    let parent = path.parent().map(|p| p.to_string_lossy().into_owned());
    Ok(listing(
        path.to_string_lossy().into_owned(),
        parent,
        entries,
    ))
}

async fn remote_files(client: &SftpSession, path: String) -> Result<Listing> {
    let path = client
        .canonicalize(path)
        .await
        .map_err(err)?
        .into_string()
        .map_err(|_| "Unsupported remote path")?;
    let parent = path
        .rsplit_once('/')
        .filter(|(_, name)| !name.is_empty())
        .map(|(parent, _)| {
            if parent.is_empty() {
                "/".into()
            } else {
                parent.to_owned()
            }
        });
    let entries = client
        .read_dir(path.clone())
        .await
        .map_err(err)?
        .filter_map(|item| {
            let name = item.file_name().into_string().ok()?;
            if !valid_name(&name) {
                return None;
            }
            let kind = item.file_type();
            Some(Entry {
                name,
                dir: kind.is_dir(),
                file: kind.is_file(),
                size: item.metadata().len(),
            })
        })
        .collect();
    Ok(listing(path, parent, entries))
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub enum Operation {
    List {
        path: String,
    },
    Download {
        local: String,
        remote: String,
        name: String,
        overwrite: bool,
    },
    Upload {
        local: String,
        remote: String,
        name: String,
        overwrite: bool,
    },
    Read {
        path: String,
    },
    Save {
        path: String,
        content: String,
        original: String,
    },
}
#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Reply {
    Files { listing: Listing },
    Text { content: String },
    Done,
    Conflict,
}
#[derive(Serialize)]
pub struct Progress {
    bytes: u64,
    total: u64,
}

#[tauri::command]
pub async fn sftp_operation(
    state: State<'_, Browsers>,
    id: String,
    operation: Operation,
    progress: Channel<Progress>,
) -> Result<Reply> {
    let browser = state.get(&id)?;
    let mut closed = browser.cancel.subscribe();
    let client = browser.client.lock().await;
    let client = client.as_ref().ok_or("SFTP is still connecting")?;
    if *closed.borrow() {
        return Err("SFTP session closed".into());
    }
    tokio::select! {
        _=closed.changed()=>Err("SFTP session closed".into()),
        result=run(client,operation,progress)=>result,
    }
}

async fn run(
    client: &SftpSession,
    operation: Operation,
    progress: Channel<Progress>,
) -> Result<Reply> {
    match operation {
        Operation::List { path } => Ok(Reply::Files {
            listing: remote_files(client, path).await?,
        }),
        Operation::Read { path } => Ok(Reply::Text {
            content: read_text(client, &path).await?,
        }),
        Operation::Save {
            path,
            content,
            original,
        } => {
            if content.len() > MAX_TEXT {
                return Err("Text is larger than 1 MiB".into());
            }
            if read_text(client, &path).await? != original {
                return Err("The remote file changed. Reload it before saving.".into());
            }
            write_remote(
                client,
                &path,
                content.as_bytes(),
                content.len() as u64,
                true,
                progress,
            )
            .await
        }
        Operation::Download {
            local,
            remote,
            name,
            overwrite,
        } => {
            let (local, remote) = paths(&local, &remote, &name)?;
            if !overwrite && local.try_exists().map_err(err)? {
                return Ok(Reply::Conflict);
            }
            if !client
                .symlink_metadata(remote.clone())
                .await
                .map_err(err)?
                .file_type()
                .is_file()
            {
                return Err("Choose a regular file".into());
            }
            let mut input = client.open(remote).await.map_err(err)?;
            let total = input.metadata().await.map_err(err)?.len();
            let temp = tempfile::NamedTempFile::new_in(local.parent().unwrap()).map_err(err)?;
            let output = tokio::fs::File::from_std(temp.reopen().map_err(err)?);
            copy(&mut input, output, total, progress).await?;
            input.close().await.map_err(err)?;
            if overwrite {
                temp.persist(local).map_err(err)?;
            } else {
                temp.persist_noclobber(local).map_err(err)?;
            }
            Ok(Reply::Done)
        }
        Operation::Upload {
            local,
            remote,
            name,
            overwrite,
        } => {
            let (local, remote) = paths(&local, &remote, &name)?;
            if !tokio::fs::symlink_metadata(&local)
                .await
                .map_err(err)?
                .is_file()
            {
                return Err("Choose a regular file".into());
            }
            let input = tokio::fs::File::open(local).await.map_err(err)?;
            let meta = input.metadata().await.map_err(err)?;
            if !meta.is_file() {
                return Err("Choose a regular file".into());
            }
            write_remote(client, &remote, input, meta.len(), overwrite, progress).await
        }
    }
}

fn paths(local: &str, remote: &str, name: &str) -> Result<(std::path::PathBuf, String)> {
    if !valid_name(name) || !Path::new(local).is_absolute() || !remote.starts_with('/') {
        return Err("Invalid file path".into());
    }
    Ok((
        Path::new(local).join(name),
        format!("{}/{name}", remote.trim_end_matches('/')),
    ))
}

const MAX_TEXT: usize = 1024 * 1024;
async fn read_text(client: &SftpSession, path: &str) -> Result<String> {
    if !client
        .symlink_metadata(path)
        .await
        .map_err(err)?
        .file_type()
        .is_file()
    {
        return Err("Choose a regular file".into());
    }
    let mut input = client.open(path).await.map_err(err)?;
    let mut bytes = Vec::new();
    (&mut input)
        .take(MAX_TEXT as u64 + 1)
        .read_to_end(&mut bytes)
        .await
        .map_err(err)?;
    input.close().await.map_err(err)?;
    if bytes.len() > MAX_TEXT || bytes.contains(&0) {
        return Err("Only text files up to 1 MiB can be edited".into());
    }
    String::from_utf8(bytes).map_err(|_| "Only UTF-8 text files can be edited".into())
}

async fn copy<W: AsyncWrite + Unpin>(
    mut input: impl AsyncRead + Unpin,
    mut output: W,
    total: u64,
    progress: Channel<Progress>,
) -> Result<W> {
    let mut buf = vec![0; 64 * 1024];
    let mut bytes = 0;
    let mut last = Instant::now();
    loop {
        let n = input.read(&mut buf).await.map_err(err)?;
        if n == 0 {
            break;
        }
        output.write_all(&buf[..n]).await.map_err(err)?;
        bytes += n as u64;
        if last.elapsed().as_millis() >= 100 {
            let _ = progress.send(Progress { bytes, total });
            last = Instant::now()
        }
    }
    output.flush().await.map_err(err)?;
    if bytes != total {
        return Err("File size changed during transfer".into());
    }
    let _ = progress.send(Progress { bytes, total });
    Ok(output)
}

async fn write_remote(
    client: &SftpSession,
    path: &str,
    input: impl AsyncRead + Unpin,
    total: u64,
    overwrite: bool,
    progress: Channel<Progress>,
) -> Result<Reply> {
    let exists = client.try_exists(path).await.map_err(err)?;
    if exists && !overwrite {
        return Ok(Reply::Conflict);
    }
    let mut attrs = FileAttributes::empty();
    if exists {
        let meta = client.symlink_metadata(path).await.map_err(err)?;
        if !meta.file_type().is_file() {
            return Err("Only regular files can be replaced".into());
        }
        attrs.permissions = meta.permissions.map(|mode| mode & 0o777);
    }
    let (parent, _) = path.rsplit_once('/').ok_or("Invalid remote path")?;
    let temp = format!("{parent}/.relay-{}.part", uuid::Uuid::new_v4());
    let flags = OpenFlags::WRITE | OpenFlags::CREATE | OpenFlags::EXCLUDE;
    let output = client
        .open_with_flags_and_attributes(temp.clone(), flags, attrs)
        .await
        .map_err(err)?;
    let result = async {
        let file = copy(input, output, total, progress).await?;
        file.close().await.map_err(err)?;
        if exists {
            if !client.posix_rename(temp.clone(), path).await.map_err(err)? {
                return Err("This server lacks atomic overwrite support".into());
            }
        } else {
            client.rename(temp.clone(), path).await.map_err(err)?;
        }
        Ok(Reply::Done)
    }
    .await;
    if result.is_err() {
        let _ = client.remove_file(temp).await;
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transfer_names_stay_in_selected_directory() {
        for name in ["..", "a/b", "a\\b", "/root", ""] {
            assert!(!valid_name(name));
        }
        assert!(valid_name("report 2026.txt"));
    }

    #[test]
    fn sftp_uses_profiles_and_never_opens_tunnels() {
        let host = Host {
            address: "staging".into(),
            forward: "8090:localhost:80".into(),
            jump: "gateway".into(),
            ..Default::default()
        };
        let args = ssh_args(host.clone(), None).unwrap();
        assert!(args.contains(&"gateway".to_owned()));
        assert!(!args.contains(&"-L".to_owned()));
        assert_eq!(args.last().unwrap(), "sftp");
        let shared = ssh_args(host, Some(Path::new("socket"))).unwrap();
        assert!(shared.contains(&"ProxyCommand=false".to_owned()));
        assert!(shared.contains(&"-s".to_owned()));
    }

    #[cfg(target_os = "linux")]
    #[tokio::test]
    async fn transfer_and_edit_with_openssh() {
        let Some(server) = [
            "/usr/libexec/openssh/sftp-server",
            "/usr/lib/openssh/sftp-server",
        ]
        .into_iter()
        .find(|path| Path::new(path).exists()) else {
            return;
        };
        let local = tempfile::tempdir().unwrap();
        let remote = tempfile::tempdir().unwrap();
        let mut child = Command::new(server)
            .current_dir(remote.path())
            .kill_on_drop(true)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        let client = SftpSession::new(tokio::io::join(
            child.stdout.take().unwrap(),
            child.stdin.take().unwrap(),
        ))
        .await
        .unwrap();
        let name = "file with spaces.txt";
        let data = "a".repeat(140000);
        std::fs::write(local.path().join(name), &data).unwrap();
        let transfer = |upload: bool, overwrite: bool| {
            let local = local.path().display().to_string();
            let remote = remote.path().display().to_string();
            let name = name.to_owned();
            if upload {
                Operation::Upload {
                    local,
                    remote,
                    name,
                    overwrite,
                }
            } else {
                Operation::Download {
                    local,
                    remote,
                    name,
                    overwrite,
                }
            }
        };
        let progress = || Channel::new(|_| Ok(()));
        assert!(matches!(
            run(&client, transfer(true, false), progress())
                .await
                .unwrap(),
            Reply::Done
        ));
        assert!(matches!(
            run(&client, transfer(true, false), progress())
                .await
                .unwrap(),
            Reply::Conflict
        ));
        assert!(matches!(
            run(&client, transfer(false, false), progress())
                .await
                .unwrap(),
            Reply::Conflict
        ));
        let listing = remote_files(&client, ".".into()).await.unwrap();
        assert_eq!(listing.entries[0].name, name);
        let path = remote.path().join(name).display().to_string();
        let save = || Operation::Save {
            path: path.clone(),
            original: data.clone(),
            content: "edited".into(),
        };
        run(&client, save(), progress()).await.unwrap();
        assert!(run(&client, save(), progress()).await.is_err());
        run(&client, transfer(false, true), progress())
            .await
            .unwrap();
        assert_eq!(
            std::fs::read_to_string(local.path().join(name)).unwrap(),
            "edited"
        );
    }
}
