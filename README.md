# Relay

Relay is a local desktop SSH manager for Fedora. It uses Tauri, React, xterm.js, portable-pty, SQLite and your installed OpenSSH client. Windows and macOS builds have yet to be tested.

## Run on Fedora

Run `./src-tauri/target/release/relay` after building or install the RPM from `target/rpm/RPMS/x86_64/` with Fedora Software. The installed command is `relay-ssh`. The desktop launcher is called Relay. Open one instance at a time. Multiple instances can overwrite each other's library changes.

For development install Rust, Node.js, npm, OpenSSH, the WebKitGTK 4.1 and GTK 3 development packages, libayatana-appindicator-gtk3, and rpm-build. Run `npm ci`, then `npm run tauri dev`. Use `npm test` for type checking and Rust tests. Use `npm run rpm` to compile the release and package with rpmbuild. The Fedora packaging script avoids Tauri CLI's dependency on the development symlink for the tray library.

## Connect

- Choose **New host**. Enter a hostname or IP address and your username. Leave the port blank to respect OpenSSH config. The usual default is 22.
- Choose **Password** to enter your password when prompted. **Private key** references a file on disk. **Public key / agent** lets SSH use public key authentication including your running agent. **OpenSSH defaults** follows your client configuration.
- **Import SSH config** adds literal Host aliases from ~/.ssh/config. Import skips wildcard patterns, Include files and duplicate addresses. OpenSSH resolves alias settings on connection. Aliases in included files can be added by hand.
- Select a host card to connect. Verify the server fingerprint before accepting a new host key. An open session means the terminal process is running, including during authentication. Recent hosts are ordered by last connection attempt.
- Connection options accept a jump host such as user@bastion and one local tunnel such as 8080:localhost:80. The tunnel listens on IPv4 loopback while the session is active. Optional retry runs up to three times on SSH exit 255, including authentication failures.
- Click the split icons to duplicate the current shell or connection. **+ Host** adds another machine to the tab. All panes share the tab's split direction. **Broadcast** sends one command to every pane in the current tab. Check the prompts first. **Resources** inserts a Linux CPU, memory and disk command. Press Enter to run it.
- Use the shell's up arrow for history. Snippets insert text into the selected pane. Avoid saving secrets in snippets. Closing a tab ends its sessions. The tray menu supports hide, show and quit on desktops that display AppIndicators.

| Shortcut | Action |
| --- | --- |
| Ctrl K | Find hosts |
| Ctrl Shift N | New host |
| Ctrl Shift T | Local terminal |
| Ctrl Shift W | Close focused pane |
| Ctrl Shift C / V | Copy selection / paste |

## Local data

On Fedora the default database is ~/.local/share/local.relay.desktop/relay.sqlite. Settings can export and restore JSON backups. Restore replaces the current library. Only restore trusted backups. The database and backups store plaintext profiles, key paths, snippets, preferences and up to 300 session events. OpenSSH handles credentials and known hosts. Relay does not record terminal output or passwords. SSH configuration, private key files and shell history are separate from backups.

Cloud sync and SFTP are outside this build.

## Project reference

See the [product requirements](doc/PRD.md) for intended behavior and [progress tracker](progress.md) for what works, known limitations and outstanding tests. Update the tracker in the same change as relevant implementation, packaging or verification work.

[Desktop builds](.github/workflows/build.yml) runs on pushes to main, version tags beginning with v, pull requests and manual dispatch. Download the Fedora RPM, Windows NSIS installer or universal macOS DMG from the workflow run's Artifacts section. Builds are unsigned and are not published as releases.
