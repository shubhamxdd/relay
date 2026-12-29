# Relay product requirements

## Purpose

Relay is a personal desktop SSH client for people who maintain many machines. A user should be able to find a server by a familiar name, connect without retyping connection details, and work across multiple terminals without losing context.

Fedora Workstation is the primary environment. The same library and terminal workflows should work on Windows and macOS. The working name is Relay.

## Product principles

- Make frequent actions keyboard accessible and keep the host library one action away from any session.
- Use native window controls, file pickers, desktop integration and familiar platform shortcuts. Favor compact controls, a persistent sidebar and tabs, legible text and clear focus indicators.
- Work without an account, cloud service or external network dependency beyond the connections the user initiates.
- Reuse system OpenSSH behavior so users retain control of SSH configuration, identities, agent access, jump hosts and server trust.

## Core journeys and requirements

### 1. Build and navigate a machine library

A user can add, edit, favorite and delete a host. The required destination is a hostname, IP address or SSH alias. A profile can also hold a display name, username, port, authentication preference, key file reference, group, tags, icon, color, jump host, tunnel settings and reconnect preference. Blank overrides should respect SSH configuration.

- Offer compact list and card views. Search across name, address, username, tags and group. Provide recent and favorite views and organization by group or folder.
- Let a user import named Host entries from their SSH config without changing the source file. Avoid duplicate imports and wildcard patterns. Explain skipped or unreadable entries.
- Make the destination, active sessions and selected context clear even when several profiles have similar names. Distinguish connecting, authenticated, disconnected and failed states. An open process alone does not prove authentication.
- Confirm destructive actions and explain validation errors without discarding edits.

Show SSH reachability with a green or hollow indicator and Linux CPU, RAM and root disk usage bars on host cards and in the list. Keep unavailable readings distinct from zero. Allow optional per-host monitoring through a key or agent without a terminal. Never prompt for credentials in a background check.

### 2. Connect and authenticate

Users should be able to connect with username and password, a private key, an SSH agent or their existing OpenSSH defaults. Password and private key workflows have priority. Support passphrase prompts and interactive authentication. Allow jump hosts and local port forwarding with an explicit local port and destination. Bind local tunnels to loopback by default.

Keep first-use host key prompts, fingerprint details and changed-key errors visible. Never silently accept a changed key. Allow manual reconnection and bounded, opt-in retries for transient failures. A user closing a session must cancel retries. Failed connections should leave diagnostic output available.

### 3. Work across sessions

- Open independent remote and local terminals in tabs. Preserve sessions, scrollback and shell state while navigating the library or switching tabs.
- Split horizontally or vertically. Support different hosts in one tab, clear pane focus, resize handling, copying, pasting, keyboard navigation and closing one pane independently.
- Support configurable terminal fonts, sizes and color themes. Preserve shell history navigation and provide reusable command snippets. Selecting a snippet should allow review before execution.
- Make broadcasting deliberate. Show the scope and target count before sending a command. Never include terminals outside the selected scope.
- Make CPU, memory and disk usage accessible for supported systems. Explain missing tools and avoid disruptive remote operations.
- Provide a local connection log with host identity, time and session outcome. Support clearing events. Keep terminal contents and typed credentials out of logs.
- Offer tray controls where the desktop supports them. Hiding the app preserves running sessions. Quitting releases terminals and tunnels.

### 4. Preserve and recover local data

Store profiles, organization, preferences, snippets and connection events in a versioned local library. Use SQLite for local persistence. Export and restore portable backups, identify sensitive metadata, validate formats before replacement and require explicit confirmation. Invalid backups must leave existing data intact.

Request passwords and passphrases through OpenSSH. Keep key material in user-selected files. Exclude secrets and key contents from application records, logs, backups and diagnostics. Treat snippets as user-authored plaintext and discourage embedding secrets. Any future credential saving must be opt-in and use the OS credential store.

### 5. Ask the optional OpenRouter assistant

- Request disabled reasoning for chat and output summaries.

- Let users inspect the latest provider response and save its JSON explicitly, including errors and unusable replies. Surface HTTP status and retry timing when available. Exclude authorization headers and raw diagnostics from chat history and backups.
- Support @ mentions of saved machines in natural language, with local autocomplete and explicit resolution of ambiguous names. Unknown tags must never fall back to another host.
- Render Markdown replies and retain chat messages locally across restarts. Allow clearing stored messages without changing approvals. Exclude terminal data and local action events.

- Let the user bring an OpenRouter API key and select a model. Use the OS keyring where available and clearly indicate a session-only fallback. Provide a way to remove the key. Keep library and SSH features usable with AI disabled.
- Support conversation, questions about live Linux CPU, memory, disk and uptime, SSH connections to saved or temporary destinations, and custom command suggestions. Show the exact destination and action before connecting or running a command. Require an explicit target when names are ambiguous.
- Keep passwords, passphrases and key selection in local SSH controls. Keep profiles and connection logs out of model requests. Share command output only after explicit review and confirmation of the exact excerpt. Explain which messages leave the device. Show actual command results locally and distinguish them from model suggestions.
- Let users refuse an action, approve once or remember an exact command for a specific saved destination. Allow reviewing and revoking saved approvals. A different command, account or destination requires a new decision. Never treat a model reply as user approval.
- Default to the focused machine. Use the matching interactive shell in the main workspace, preserving its directory and environment. Open a main tab only when needed. Wait for a usable shell prompt, show the exit status in chat and offer optional editable output review for an AI summary. Never run actions from a summary response. Support a combined CPU, memory and disk request. Never replay a failed command automatically. Cancel a pending request without starting SSH, and make it possible to stop running commands.

### 6. Manage files with SFTP

Open a two-pane file browser from a saved host or terminal. Support local and remote browsing, drag-and-drop transfers, uploads, downloads, remote editing, overwrite confirmation and transfer errors. Reuse a matching authenticated connection when available. Preserve the destination on failed transfers and check for intervening edits before saving.

## Delivery and quality

The desktop architecture uses Tauri with a Rust backend, React and TypeScript interface, xterm.js and native pseudoterminals. Pass SSH arguments directly to the client. Validate host options and ports, and report a missing SSH executable clearly.

| Platform | Distribution target |
| --- | --- |
| Fedora Workstation x86_64 | RPM with desktop launcher and OpenSSH dependency |
| Windows x64 | NSIS installer and system OpenSSH client |
| macOS Intel and Apple Silicon | Universal app in a DMG and system OpenSSH client |

Build from locked dependencies and retain platform installers for testing. The application must run without a development server. Keep terminal input responsive during long output, large pastes and concurrent sessions. Use focus indicators, text labels and sufficient contrast so status is understandable without color alone.

## Acceptance scenarios

1. Import a config twice, add a manual host, edit tags and favorite it, restart and locate the same profile by keyboard search. Existing aliases remain usable.
2. Connect to authorized test hosts with password, key, agent and jump host. Verify that bad credentials, changed host keys and an unavailable destination are reported without exposing secrets.
3. Open multiple tabs, split one across two machines, switch to the library and back, and confirm terminal state survives. Close one pane and verify the others remain usable.
4. Review a snippet before execution. Broadcast a harmless command to one tab and confirm other tabs receive nothing.
5. Start a local tunnel, verify it is loopback-only, then close its session and confirm the port is released. Interrupt a session and verify retries are bounded and cancellable.
6. Restore a backup into a clean library. Verify organizational metadata and settings survive, private keys remain external and malformed input cannot overwrite valid records.
7. Install, launch, hide, restore and quit on each supported desktop. Verify keyboard navigation, local shell operation and persistence across restart.

## Later scope

- **Android APK** should support personal SSH access on Android through Tauri 2. Use an embedded SSH client for remote sessions, Android credential storage and a touch-friendly terminal with on-screen keyboard support. Adapt desktop-only features such as the tray and desktop file picker. Verify authentication and file transfers on a device before distributing a signed APK.
- **Optional cloud sync** should preserve standalone local use. Define encryption, recovery, conflict handling and which fields may sync before enabling it. Never silently upload an existing library.

Team administration, shared vaults and hosted server management are outside the personal scope.
