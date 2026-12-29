# Relay progress

**Version 0.1.0 · Fedora build ready for personal testing.** Owner feedback received on chat and SSH behavior. New monitoring and connection reuse verified against a temporary loopback SSH server.

Update this file with every relevant change. Keep the feature summary accurate, add a dated change entry, record verification and carry unresolved gaps forward. Product requirements live in [the PRD](doc/PRD.md).

## Implementation and coverage

| Area | Implemented | Remaining checks or gaps |
| --- | --- | --- |
| Library | SQLite persistence, host editor, grid/list views, search, favorites, recent attempts, tags, colors, icons and flat groups | Test large libraries. Nested folders and independent group management are absent. |
| SSH | System OpenSSH, password prompts, private key paths, public key/agent mode, jump hosts, one local forward and optional retries | Test remote authentication and host key prompts. Shell readiness depends on prompt recognition. Test custom prompts and network loss on real hosts. |
| Import | Reads literal Host aliases in ~/.ssh/config and skips duplicates and wildcards | Include files are not scanned. OpenSSH resolves connection settings at launch. |
| Terminals | Local shell, tabs, splits, multiple destinations per tab, snippets, tab broadcast, font settings and two themes | Shell supplies history. Panes share one split direction. Resources inserts Linux commands for review and execution. Test remote sessions, clipboard and reconnect behavior. |
| Desktop and data | Tray menu, local session events, JSON backup and restore | Check tray support on the target desktop and backup round trips. Backups are plaintext and exclude private key files. Use one running app instance to avoid conflicting library writes. |
| Distribution | Fedora 45 x86_64 executable and unsigned RPM. GitHub Actions definitions for Fedora, Windows x64 and universal macOS | Fedora and Windows builds passed on GitHub. The macOS job was cancelled. Platform installation, signing and notarization remain unverified. |
| Assistant | OpenRouter panel, configurable model, keyring with session fallback, temporary connections, Linux metrics and custom commands. Raw response preview and JSON export, Markdown replies, 200-message local history and revocable exact approvals. Machine mentions, main-terminal execution, local command status and optional reviewed AI summaries. | Feature branch only. Live API, OS keyring persistence and real remote shell behavior remain unverified. Automatic dispatch needs a recognizable bracketed-paste shell prompt. Only manually reviewed and explicitly submitted output is shared. |
| Host health | SSH reachability indicator, Linux CPU, memory and root disk bars, opt-in unattended key or agent checks while browsing Hosts | Hollow means unconfirmed. Windows lacks shared SSH channels. Real fleet and proxy behavior still need testing. |
| SFTP | Local and remote browsing, filtering, single-file drag and drop, transfers, overwrite confirmation and UTF-8 editing up to 1 MiB | Test password and passphrase prompts on each platform. Remote replacement needs atomic rename support. Interrupted uploads may leave temporary files. |
| Later scope | Android APK and optional cloud sync | Android needs an embedded SSH client, platform credential storage and mobile controls. |

## Verification record

- Fedora 45 standalone release opened with the development server stopped and initialized an isolated SQLite database.
- Native Tauri smoke tests confirmed local shell input/output and three local sessions across two tabs. Browser tests used simulated host data for creation, import, tab switching and splitting.
- TypeScript checks, Vite production build and 16 Rust tests passed. Rust coverage includes SSH options, aliases, API payloads and common credential patterns. Ten TypeScript tests passed for approval scope, parsing, metric mapping, credential hints and target matching.
- The Fedora desktop entry validated. RPM header and payload digests passed. The RPM is unsigned. Installation and upgrades have not been tested.

## Next verification

- [ ] Use a real OpenRouter key to test a conversation, invalid key errors, keyring persistence and key removal. Verify the fallback with an unavailable keyring.
- [ ] Check CPU, RAM, disk, uptime, custom command approval and revocation on an authorized Linux SSH host. Check temporary password and private key connections.

- [ ] Test a real password login and private key login on authorized hosts, including a failed attempt and a known host prompt.
- [ ] Test agent access, jump hosts, tunnels and reconnect behavior. Confirm closing a pane releases its tunnel.
- [ ] Check repeated import, editing, favorites, search, restart persistence, backup restore and invalid backup handling.
- [ ] Exercise remote split panes, broadcast scope, snippets, terminal resizing, clipboard, resource commands and tray behavior.
- [ ] Complete a macOS build. Install and smoke-test each generated package on its target platform.

## Change history

### 2026-12-30

- Added SFTP to host cards and the terminal toolbar. Verified file transfers, overwrite conflicts, remote edits and stale edit detection with OpenSSH's SFTP server. A temporary loopback SSH server confirmed the native host-key helper and a shared SFTP handshake with one login.
- Added a connection timeout, prompt-based status, cancellable retries for recognized network errors and scrollback preservation. Browser tests with synthetic hosts covered the SFTP controls, failed login, manual reconnect, retry cancellation and automatic reconnect. The production frontend and native Fedora release built successfully. The unsigned release 6 RPM passed digest verification. Windows and macOS runtime behavior remains unverified.

### 2026-12-29

- Prioritized SFTP and recorded the Android APK as a later project in the PRD and README.

- Set `reasoning.enabled` to `false` in the shared OpenRouter request for chat and output summaries. Verified the payload with the Rust test suite. All 13 Rust tests, nine assistant tests and TypeScript checks passed locally.

- Added **Show raw response** and **Save JSON** for chat and summaries. The latest body stays in memory and HTTP or embedded error code 429 is distinguished from unusable content. Verified 13 Rust tests, 9 assistant tests, TypeScript, production builds and unsigned Fedora RPM release 5 digests. Simulated browser checks passed for retry timing, successful and failed replies, exact export payload, and clearing stale diagnostics. No live provider call or native save dialog test was performed.

- Removed the chat terminal and separate command launch path. Approved actions now select a matching main SSH pane or open a normal SSH tab, wait for an idle prompt and report the exit status. Output review is editable and summary responses cannot dispatch commands. The interactive workflow uses separate saved approvals because commands can now change shell state.
- Verified with an isolated Bash PTY that the working directory and environment persisted and exit codes 0 and 1 were captured. Simulated browser checks covered connection, waiting through authentication, reusing the same terminal, unknown tags and sending only the edited summary text. The production browser regression check passed and unsigned Fedora RPM release 4 passed digest verification. No live OpenRouter or user hosts were used.
- Added saved machine @ mentions with keyboard and mouse completion. Unknown or conflicting tags block dispatch. TypeScript and seven assistant tests passed, including tag parsing, duplicate names and completion.

- Added OpenSSH connection sharing, focused chat target, combined resource requests and host health. Tested real loopback SSH with disposable keys. Two samples used one authenticated connection, and a separate noninteractive key check succeeded. Browser tests with simulated data passed for card and compact layouts, reachability, usage, background opt-in, active target and combined approval. The standalone Fedora release initialized a clean library and unsigned RPM release 3 passed digest verification. No user machines were contacted.

- Fixed chat reply width and Markdown rendering. Added local history for the last 200 user and assistant messages. Frontend build and browser checks passed for Markdown, image blocking, layout, reload and clearing history.

- Added the chat sidebar, review and cancellation controls, remembered commands scoped to a saved profile, local temporary connection form and inline results. Simulated browser checks passed for key setup, credential filtering, CPU review, cancellation, saved approval reuse and revocation, and temporary agent connections. Verified the one-second CPU sample locally. The standalone Fedora build initialized a clean library. Unsigned RPM release 2 passed header and payload digest checks. No real credentials or remote hosts were used.

- Defined the optional chat workflow in the PRD. Added Rust commands for OpenRouter, OS credential storage and isolated remote commands. Added the Fedora CI D-Bus development dependency. Six Rust tests passed, including payload and credential checks. Verified SSH argument parsing with a synthetic destination and no connection. Live API, keyring and remote SSH checks remain pending.

- Added the branch, meaningful commit, verification and final merge approval rules to `AGENTS.md`. Local TypeScript checks, four Rust tests and the Vite production build passed.
- Reviewed [Desktop builds for 03a30a0](https://github.com/shubhamxdd/relay/actions/runs/52336576040). Fedora 45 and Windows x64 succeeded. The universal macOS job was cancelled with no recorded steps. The overall run failed.

### 2026-12-28

- Built the first local desktop client, Fedora packaging and the verification baseline above.
- Initialized Git on main, separated product requirements from implementation status, added maintenance instructions and defined the desktop build workflow. Re-ran type checking, Rust tests and the frontend build. Parsed workflow YAML and checked triggers, matrix targets, test steps, artifact settings and local documentation links.
