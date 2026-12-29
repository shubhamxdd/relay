use super::{arguments, err, Host, Result, Sessions};
use serde::Serialize;
use std::{
    io::{BufRead, BufReader, Read},
    net::{TcpStream, ToSocketAddrs},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant},
};
use tauri::State;

pub struct Master {
    host: Host,
    dir: tempfile::TempDir,
}
impl Master {
    #[cfg(unix)]
    pub fn create(host: &Host) -> Result<Self> {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::Builder::new()
            .prefix("relay-")
            .permissions(std::fs::Permissions::from_mode(0o700))
            .tempdir_in("/tmp")
            .map_err(err)?;
        Ok(Self {
            host: host.clone(),
            dir,
        })
    }
    pub fn socket(&self) -> PathBuf {
        self.dir.path().join("ssh")
    }
}

pub fn existing(s: &Sessions, host: &Host) -> Option<PathBuf> {
    s.lock()
        .unwrap()
        .values()
        .filter_map(|session| session.master_socket.as_ref())
        .filter(|m| m.host == *host)
        .map(Master::socket)
        .find(|p| p.exists())
}

// The only possible route is this private control socket. If it disappears,
// OpenSSH cannot fall back to a new network connection or password prompt.
pub fn shared_args(socket: &Path, command: &str) -> Vec<String> {
    vec![
        "-F".into(),
        "none".into(),
        "-T".into(),
        "-S".into(),
        socket.to_string_lossy().into_owned(),
        "-o".into(),
        "ControlMaster=no".into(),
        "-o".into(),
        "BatchMode=yes".into(),
        "-o".into(),
        "ProxyCommand=false".into(),
        "--".into(),
        "relay.invalid".into(),
        command.into(),
    ]
}

const SAMPLE: &str = r#"export LC_ALL=C
cpu=$(awk '/^cpu / {t=$2+$3+$4+$5+$6+$7+$8+$9; i=$5+$6; if(NR==1){a=t;b=i;system("sleep 1");next} if(t>a)printf "%.1f",100*(1-(i-b)/(t-a)); exit}' /proc/stat /proc/stat)
ram=$(awk '/^MemTotal:/{t=$2} /^MemAvailable:/{a=$2;seen=1} END {if(t&&seen)printf "%.1f",100*(1-a/t)}' /proc/meminfo)
disk=$(df -Pk / | awk 'NR==2 {sub(/%/,"",$5); print $5}')
printf 'relay-stats %s %s %s\n' "$cpu" "$ram" "$disk""#;

#[derive(Serialize, Debug, PartialEq)]
pub struct Health {
    reachable: bool,
    usage: Option<[f32; 3]>,
}

fn parse_sample(text: &str) -> Option<[f32; 3]> {
    let data = text.lines().find_map(|l| l.strip_prefix("relay-stats "))?;
    let mut fields = data.split_whitespace();
    let mut result = [0.; 3];
    for value in &mut result {
        *value = fields.next()?.parse().ok()?;
        if !(0.0..=100.0).contains(value) {
            return None;
        }
    }
    fields.next().is_none().then_some(result)
}

fn output(args: Vec<String>, seconds: u64) -> Option<String> {
    let mut cmd = Command::new("ssh");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let mut child = cmd
        .args(args)
        .env("SSH_ASKPASS_REQUIRE", "never")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let mut stdout = child.stdout.take()?;
    let reader = thread::spawn(move || {
        let mut data = Vec::new();
        stdout.by_ref().take(65536).read_to_end(&mut data).ok()?;
        String::from_utf8(data).ok()
    });
    let deadline = Instant::now() + Duration::from_secs(seconds);
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                return if status.success() {
                    reader.join().ok()?
                } else {
                    None
                }
            }
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(60)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    }
}

fn endpoint(config: &str) -> Option<(String, u16)> {
    let get = |k: &str| config.lines().find_map(|l| l.strip_prefix(k));
    if ["proxyjump ", "proxycommand "]
        .iter()
        .any(|k| get(k).is_some_and(|v| v != "none"))
    {
        return None;
    }
    Some((get("hostname ")?.to_owned(), get("port ")?.parse().ok()?))
}

fn reachable(host: Host) -> Option<bool> {
    if !host.jump.is_empty() {
        return None;
    }
    let mut args = vec!["-G".into()];
    args.extend(arguments(host).ok()?);
    let (addr, port) = endpoint(&output(args, 3)?)?;
    let timeout = Duration::from_millis(1400);
    for endpoint in (addr.as_str(), port).to_socket_addrs().ok()?.take(2) {
        if let Ok(stream) = TcpStream::connect_timeout(&endpoint, timeout) {
            stream.set_read_timeout(Some(timeout)).ok()?;
            let mut line = String::new();
            BufReader::new(stream.take(512)).read_line(&mut line).ok()?;
            if line.starts_with("SSH-") {
                return Some(true);
            }
        }
    }
    Some(false)
}

fn background_args(mut h: Host) -> Result<Vec<String>> {
    if !matches!(h.auth.as_str(), "key" | "agent") {
        return Err("Background checks require key authentication".into());
    }
    h.forward.clear();
    let mut args = [
        "-T",
        "-o",
        "BatchMode=yes",
        "-o",
        "StrictHostKeyChecking=yes",
        "-o",
        "UpdateHostKeys=no",
        "-o",
        "NumberOfPasswordPrompts=0",
        "-o",
        "PreferredAuthentications=publickey",
        "-o",
        "ConnectTimeout=4",
        "-o",
        "ClearAllForwardings=yes",
        "-o",
        "PermitLocalCommand=no",
        "-o",
        "RemoteCommand=none",
        "-o",
        "ControlMaster=no",
        "-o",
        "ControlPath=none",
        "-o",
        "ForwardAgent=no",
        "-o",
        "ForwardX11=no",
    ]
    .map(str::to_string)
    .to_vec();
    args.extend(arguments(h)?);
    args.push(SAMPLE.into());
    Ok(args)
}

#[tauri::command]
pub async fn health(s: State<'_, Sessions>, host: Host, background: bool) -> Result<Health> {
    let socket = existing(&s, &host);
    tauri::async_runtime::spawn_blocking(move || {
        let args = match socket {
            Some(path) => Some(shared_args(&path, SAMPLE)),
            None if background => Some(background_args(host.clone())?),
            None => None,
        };
        let result = args.and_then(|a| output(a, 8));
        let usage = result.as_deref().and_then(parse_sample);
        Ok(Health {
            reachable: result.is_some() || reachable(host).unwrap_or(false),
            usage,
        })
    })
    .await
    .map_err(err)?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn parses_bounded_percentages() {
        assert_eq!(
            parse_sample("banner\nrelay-stats 5.1 0 100\n"),
            Some([5.1, 0., 100.])
        );
        for s in ["NaN 2 3", "104 0 0", "-2 1 2", "1 2", "1 2 3 4"] {
            assert_eq!(parse_sample(&format!("relay-stats {s}")), None)
        }
    }
    #[test]
    fn avoids_direct_jump_checks() {
        let cfg = "hostname host.test\nport 2222\n";
        assert_eq!(endpoint(cfg), Some(("host.test".into(), 2222)));
        assert!(endpoint(&format!("{cfg}proxyjump jump.test")).is_none());
    }
    #[test]
    fn background_checks_are_noninteractive() {
        let mut h = Host {
            address: "test".into(),
            auth: "password".into(),
            ..Default::default()
        };
        assert!(background_args(h.clone()).is_err());
        h.auth = "agent".into();
        let args = background_args(h).unwrap();
        for v in [
            "BatchMode=yes",
            "StrictHostKeyChecking=yes",
            "ClearAllForwardings=yes",
            "PreferredAuthentications=publickey",
        ] {
            assert!(args.iter().any(|a| a == v))
        }
    }
    #[cfg(unix)]
    #[test]
    fn private_control_directory() {
        use std::os::unix::fs::PermissionsExt;
        let m = Master::create(&Host::default()).unwrap();
        assert_eq!(
            m.dir.path().metadata().unwrap().permissions().mode() & 0o777,
            0o700
        );
        let args = shared_args(&m.socket(), "uptime");
        assert!(args.contains(&"ProxyCommand=false".into()));
        assert_eq!(args.last().unwrap(), "uptime");
    }
}
