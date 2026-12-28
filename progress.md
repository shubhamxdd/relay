# Relay progress

**Version 0.1.0 · Fedora build ready for personal testing.** The owner has not yet tested the app. No live remote SSH login has been verified.

Update this file with every relevant change. Keep the feature summary accurate, add a dated change entry, record verification and carry unresolved gaps forward. Product requirements live in [the PRD](doc/PRD.md).

## Implementation and coverage

| Area | Implemented | Remaining checks or gaps |
| --- | --- | --- |
| Library | SQLite persistence, host editor, grid/list views, search, favorites, recent attempts, tags, colors, icons and flat groups | Test large libraries. Nested folders and independent group management are absent. |
| SSH | System OpenSSH, password prompts, private key paths, public key/agent mode, jump hosts, one local forward and optional retries | Test remote authentication and host key prompts. Open status tracks the process, including authentication. Exit 255 can trigger retries on authentication errors. |
| Import | Reads literal Host aliases in ~/.ssh/config and skips duplicates and wildcards | Include files are not scanned. OpenSSH resolves connection settings at launch. |
| Terminals | Local shell, tabs, splits, multiple destinations per tab, snippets, tab broadcast, font settings and two themes | Shell supplies history. Panes share one split direction. Resources inserts Linux commands for review and execution. Test remote sessions, clipboard and reconnect behavior. |
| Desktop and data | Tray menu, local session events, JSON backup and restore | Check tray support on the target desktop and backup round trips. Backups are plaintext and exclude private key files. Use one running app instance to avoid conflicting library writes. |
| Distribution | Fedora 45 x86_64 executable and unsigned RPM. GitHub Actions definitions for Fedora, Windows x64 and universal macOS | Hosted jobs have not run. Windows and macOS builds, platform behavior, signing and notarization are unverified. |
| Later scope | SFTP and cloud sync are deferred | Plan after the local SSH workflow is tested. |

## Verification record

- Fedora 45 standalone release opened with the development server stopped and initialized an isolated SQLite database.
- Native Tauri smoke tests confirmed local shell input/output and three local sessions across two tabs. Browser tests used simulated host data for creation, import, tab switching and splitting.
- TypeScript checks, Vite production build and four Rust tests passed. Rust coverage includes alias parsing, invalid ports, SSH options and respecting config defaults.
- The Fedora desktop entry validated. RPM header and payload digests passed. The RPM is unsigned. Installation and upgrades have not been tested.

## Next verification

- [ ] Test a real password login and private key login on authorized hosts, including a failed attempt and a known host prompt.
- [ ] Test agent access, jump hosts, tunnels and reconnect behavior. Confirm closing a pane releases its tunnel.
- [ ] Check repeated import, editing, favorites, search, restart persistence, backup restore and invalid backup handling.
- [ ] Exercise remote split panes, broadcast scope, snippets, terminal resizing, clipboard, resource commands and tray behavior.
- [ ] Run GitHub Actions after publishing the repository. Install and smoke-test each generated package on its target platform.

## Change history

### 2026-12-28

- Built the first local desktop client, Fedora packaging and the verification baseline above.
- Initialized Git on main, separated product requirements from implementation status, added maintenance instructions and defined the desktop build workflow. Re-ran type checking, Rust tests and the frontend build. Parsed workflow YAML and checked triggers, matrix targets, test steps, artifact settings and local documentation links.
