# Working on Relay

- Read `doc/PRD.md` for product intent and `progress.md` for current behavior, limitations and verification.
- Update `progress.md` in the same change as any relevant feature, fix, build, packaging, platform, security or testing change. Record what changed, checks actually run and remaining gaps. Keep unverified behavior clearly marked. Formatting-only edits need no entry.
- Keep implementation status and test history out of the PRD. Change the PRD when the agreed product requirements change.
- Use synthetic host data for tests. Never commit local profiles, backups, key files, credentials or terminal transcripts.
