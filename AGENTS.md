# Working on Relay

## Branches and approval

1. Create a new branch for each task before changing files. Keep work off `main`.
2. Make focused commits whenever a meaningful unit of work is complete. Include relevant updates to `progress.md` with the work.
3. Test and verify the branch. Review the diff and report what changed, the commit IDs, checks run and any outstanding issues.
4. Stop and wait for the repository owner's explicit final approval of the reviewed changes before merging into `main`. Passing checks, a request to implement a feature or approval of a plan do not authorize a merge. If the branch changes after review, verify it again and request fresh approval.

## Project records

- Read `doc/PRD.md` for product intent and `progress.md` for current behavior, limitations and verification.
- Update `progress.md` in the same change as any relevant feature, fix, build, packaging, platform, security or testing change. Record what changed, checks actually run and remaining gaps. Keep unverified behavior clearly marked. Formatting-only edits need no entry.
- Keep implementation status and test history out of the PRD. Change the PRD when the agreed product requirements change.
- Use synthetic host data for tests. Never commit local profiles, backups, key files, credentials or terminal transcripts.
