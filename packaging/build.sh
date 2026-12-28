#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
npm run build
cargo build --manifest-path src-tauri/Cargo.toml --locked --release --features custom-protocol -j 3
rpmbuild -bb --define "_topdir $PWD/target/rpm" --define "project $PWD" packaging/relay.spec
