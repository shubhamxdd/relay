// OpenSSH invokes this executable as its askpass helper. Only the private
// loopback exchange carries the answer, never a file, argument or log.
use crate::{err, Result};
use std::{
    io::{Read, Write},
    net::TcpStream,
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::ipc::Channel;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
    sync::oneshot,
};

pub type Pending = Arc<Mutex<Option<oneshot::Sender<String>>>>;
const ADDRESS: &str = "RELAY_ASKPASS_ADDRESS";
const TOKEN: &str = "RELAY_ASKPASS_TOKEN";

pub fn helper() {
    if std::env::var_os(ADDRESS).is_none() {
        return;
    }
    std::process::exit(if respond().is_ok() { 0 } else { 1 })
}

fn respond() -> Result<()> {
    let destination = std::env::var(ADDRESS).map_err(err)?;
    let token = std::env::var(TOKEN).map_err(err)?;
    let prompt = std::env::args().nth(1).unwrap_or_default();
    let mut stream = TcpStream::connect(destination).map_err(err)?;
    stream.write_all(token.as_bytes()).map_err(err)?;
    stream.write_all(prompt.as_bytes()).map_err(err)?;
    stream.shutdown(std::net::Shutdown::Write).map_err(err)?;
    let mut answer = Vec::new();
    stream.read_to_end(&mut answer).map_err(err)?;
    if answer.is_empty() {
        return Err("Cancelled".into());
    }
    std::io::stdout().write_all(&answer).map_err(err)
}

pub async fn configure(
    command: &mut tokio::process::Command,
    pending: Pending,
    prompt: Channel<String>,
) -> Result<tokio::task::JoinHandle<()>> {
    let listener = TcpListener::bind("127.0.0.1:0").await.map_err(err)?;
    let token = uuid::Uuid::new_v4().to_string();
    command
        .env("SSH_ASKPASS", std::env::current_exe().map_err(err)?)
        .env("SSH_ASKPASS_REQUIRE", "force")
        .env(ADDRESS, listener.local_addr().map_err(err)?.to_string())
        .env(TOKEN, &token);
    Ok(tokio::spawn(async move {
        while let Ok((mut stream, _)) = listener.accept().await {
            let mut bytes = Vec::new();
            let read = tokio::time::timeout(
                Duration::from_secs(3),
                (&mut stream).take(8192).read_to_end(&mut bytes),
            )
            .await;
            if !matches!(read, Ok(Ok(_))) || !bytes.starts_with(token.as_bytes()) {
                continue;
            }
            let message = String::from_utf8_lossy(&bytes[token.len()..]).into_owned();
            let (sender, receiver) = oneshot::channel();
            *pending.lock().unwrap() = Some(sender);
            if prompt.send(message).is_err() {
                break;
            }
            if let Ok(answer) = receiver.await {
                let _ = stream.write_all(answer.as_bytes()).await;
                let _ = stream.write_all(b"\n").await;
            }
        }
    }))
}
