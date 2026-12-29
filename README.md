# Relay

Relay is a local desktop SSH manager for Fedora. It uses Tauri, React, xterm.js, portable-pty, SQLite and your installed OpenSSH client. Windows and macOS builds have yet to be tested.

## Run on Fedora

Run `./src-tauri/target/release/relay` after building or install the RPM from `target/rpm/RPMS/x86_64/` with Fedora Software. The installed command is `relay-ssh`. The desktop launcher is called Relay. Open one instance at a time. Multiple instances can overwrite each other's library changes.

For development install Rust, Node.js, npm, OpenSSH, the WebKitGTK 4.1 and GTK 3 development packages, libayatana-appindicator-gtk3, and rpm-build. Run `npm ci`, then `npm run tauri dev`. Use `npm test` for type checking and Rust tests. Use `npm run rpm` to compile the release and package with rpmbuild. The Fedora packaging script avoids Tauri CLI's dependency on the development symlink for the tray library.

## Connect

- Choose **New host**. Enter a hostname or IP address and your username. Leave the port blank to respect OpenSSH config. The usual default is 22.
- Choose **Password** to enter your password when prompted. **Private key** references a file on disk. **Public key / agent** lets SSH use public key authentication including your running agent. **OpenSSH defaults** follows your client configuration.
- **Import SSH config** adds literal Host aliases from ~/.ssh/config. Import skips wildcard patterns, Include files and duplicate addresses. OpenSSH resolves alias settings on connection. Aliases in included files can be added by hand.
- Select a host card to connect. Verify the server fingerprint before accepting a new host key. The terminal shows Connecting until Relay recognizes a shell prompt. Custom prompts and shells without bracketed paste may stay in this state. Recent hosts are ordered by last connection attempt.
- Connection options accept a jump host such as user@bastion and one local tunnel such as 8080:localhost:80. The tunnel listens on IPv4 loopback while the session is active. Relay uses a 15-second connection timeout and sends keepalives every 30 seconds. Optional retries wait 5, 10 and 20 seconds after recognized network failures. Failed logins and host key errors require manual action. Cancel a scheduled retry from the terminal header. Reconnecting starts a fresh shell and preserves scrollback.
- Click the split icons to duplicate the current shell or connection. **+ Host** adds another machine to the tab. All panes share the tab's split direction. **Broadcast** sends one command to every pane in the current tab. Check the prompts first. **Resources** inserts a Linux CPU, memory and disk command. Press Enter to run it.
- Use the shell's up arrow for history. Snippets insert text into the selected pane. Avoid saving secrets in snippets. Closing a tab ends its sessions. The tray menu supports hide, show and quit on desktops that display AppIndicators.

| Shortcut | Action |
| --- | --- |
| Ctrl K | Find hosts |
| Ctrl Shift N | New host |
| Ctrl Shift T | Local terminal |
| Ctrl Shift W | Close focused pane |
| Ctrl Shift C / V | Copy selection / paste |

## SFTP

Open the folder button on a host card or **SFTP** in the terminal toolbar. Relay uses the saved SSH profile and can share a matching OpenSSH connection on Fedora and macOS. If needed, respond to the SSH prompt in the dialog. Verify the fingerprint before accepting a new host key.

- Browse the local and remote folders, enter a path and press Enter, or filter by filename. Drag a regular file across the panes or use the transfer arrows. Each transfer targets the opposite pane's current folder.
- Confirm replacements when prompted. Relay stages transfers under temporary names. Remote overwrites require the OpenSSH atomic rename extension. An interrupted upload can leave a hidden `.relay-*.part` file. Reconnect and retry manually.
- Use the pencil to edit UTF-8 text up to 1 MiB. Relay checks for changes since opening the file before saving. Saving replaces the file through a temporary copy, which can change ownership and extended attributes.

## Host health

While Hosts is visible, Relay checks saved destinations in groups of up to four and refreshes 30 seconds after each pass. A green dot means Relay saw an SSH banner or successfully ran a sample. A hollow dot means reachability is unconfirmed. Firewalls, proxy rules and sleeping machines can all prevent an answer. Relay uses OpenSSH configuration to resolve aliases and skips direct banner checks for jump hosts and proxies.

On Fedora and macOS, each new interactive SSH session creates a private OpenSSH control socket. Linux host-card samples use a separate channel on that connection. Windows requires opt-in background checks to collect host-card metrics.

CPU is sampled over one second, RAM uses Linux available memory and Disk shows usage of the root filesystem. Missing readings appear as dashes. To allow readings without a session, edit a host, choose **Private key** or **Public key / agent**, and enable **Check CPU, RAM and disk without an open session**. These checks make periodic noninteractive SSH logins, require a trusted host key and do not create tunnels. The setting defaults to off and resets when restoring a backup.

## Local data

On Fedora the default database is ~/.local/share/local.relay.desktop/relay.sqlite. Settings can export and restore JSON backups. Restore replaces the current library. Only restore trusted backups. The database and backups store plaintext profiles, key paths, snippets, preferences and up to 300 session events. OpenSSH handles credentials and known hosts. Relay does not record terminal output or passwords. SSH configuration, private key files and shell history are separate from backups.

Android APK support and optional cloud sync are planned for later. See the [product requirements](doc/PRD.md) for the scope.

## Project reference

See the [product requirements](doc/PRD.md) for intended behavior and [progress tracker](progress.md) for what works, known limitations and outstanding tests. Update the tracker in the same change as relevant implementation, packaging or verification work.

[Desktop builds](.github/workflows/build.yml) runs on pushes to main, version tags beginning with v, pull requests and manual dispatch. Download the Fedora RPM, Windows NSIS installer or universal macOS DMG from the workflow run's Artifacts section. Builds are unsigned and are not published as releases.

## OpenRouter chat

Open **Chat** in the tab bar. Paste your OpenRouter API key only into the masked API key field in chat settings. The default model ID is `openrouter/auto`. You can replace it with a specific OpenRouter model ID. Requests may incur charges. Relay attempts to store the key in the OS keyring and falls back to process memory when saving fails. **Forget key** clears memory and attempts to remove the keyring entry.

- Type `@` to choose a saved machine. Click a suggestion or use the arrow keys and Tab. For example, “On @aws-micro, connect and run pwd, then tell me its status.” Use one host per message. Names with spaces use `@[My Server]`. Unknown names stop the request.
- Chat selects the matching main terminal, preferring the focused pane. If there is no active match, it opens a normal SSH tab. Complete any login or host-key prompts there. Approved commands run in the actual interactive shell, preserving changes to the working directory and environment. Check the current account and directory before approving, especially after switching users or nesting SSH. Existing approvals for separate SSH commands do not transfer to interactive execution.
- Automatic dispatch waits up to 90 seconds for a recognizable idle shell prompt with bracketed paste enabled. Use Bash with a standard prompt. Other shells, customized prompts, interactive programs and command lines with unfinished input may not work. A shell wrapper surrounds the approved text with output markers and captures the exit status. It may appear in shell history.
- Chat reports the exit code locally. Use Ctrl+C in the main terminal to interrupt. **Stop tracking** or closing chat leaves a running command alone. **Review output for AI summary** lets you edit a bounded excerpt of the latest result. Only **Send for summary** shares that excerpt. Remove secrets first. The summary cannot launch actions. Output and summaries are excluded from saved chat history.
- Pick a saved machine and ask “What’s the CPU usage?” or mention a unique host name in the message. Review the destination and exact command. The built-in CPU, memory, disk and uptime checks target Linux. Other requests can produce custom shell commands. Review them carefully before running them.
- For a one-off connection, type `connect alice@192.0.2.1:22` or select **Temporary SSH connection**. Select password, key file, agent or OpenSSH defaults, then confirm the connection. Enter passwords and passphrases only in OpenSSH prompts. Key paths are selected locally.
- Choosing **Approve & save** allows a matching command to run on future requests with that same saved host selected. This permission is exact, including the command text and connection profile. External SSH config changes can still change an alias destination. Revoke approvals in chat settings before changing aliases. Approvals are stored locally in plaintext outside backups. Never save commands containing secrets.
- The last 200 user and assistant messages persist locally in plaintext outside backups. Use Clear chat to remove them. Terminal output and local action events are excluded. Closing the local SSH process does not guarantee a remote task has stopped.
- Ordinary chat sends up to 12 recent user and assistant messages to OpenRouter and the selected model provider. Anything typed into a message, including a host name, can leave the device. The credential filter catches only common patterns. Never paste secrets. Relay does not automatically send terminal output, host profiles, SSH credentials or the saved approvals list. Direct `connect user@host` requests use local parsing.

### Inspect an OpenRouter reply

After a chat or summary request, choose **Show raw response** beside the HTTP status. The preview formats the latest response for reading. **Save JSON** opens the system file picker with `openrouter-response.json` as the default. The file contains the provider JSON body, without request headers or an added metadata envelope. Relay masks exact copies of the configured key and wraps non-JSON bodies in a JSON object with a `body` field. Review files for sensitive content before sharing them.

Relay distinguishes an HTTP or provider error code 429 from an empty reply and displays a retry interval when supplied. The raw body is held in memory until the next request, clearing chat or closing the panel. A network failure with no response has no JSON to inspect. Old responses cannot be recovered.

Use Node.js 24 or newer for the TypeScript-based assistant tests. Linux builds also require D-Bus development headers (`dbus-devel` on Fedora).
