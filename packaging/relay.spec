Name: relay-ssh
Version: 0.1.0
Release: 6%{?dist}
Summary: Local SSH host manager and tabbed terminal
License: LicenseRef-Proprietary
Requires: openssh-clients
Requires: libayatana-appindicator-gtk3
%global debug_package %{nil}

%description
Manage local SSH profiles and open multiple interactive terminal sessions.

%install
install -Dm755 "%{project}/src-tauri/target/release/relay" "%{buildroot}%{_bindir}/relay-ssh"
install -Dm644 "%{project}/src-tauri/icons/128x128.png" "%{buildroot}%{_datadir}/icons/hicolor/128x128/apps/relay-ssh.png"
install -Dm644 "%{project}/packaging/relay-ssh.desktop" "%{buildroot}%{_datadir}/applications/relay-ssh.desktop"

%files
%{_bindir}/relay-ssh
%{_datadir}/icons/hicolor/128x128/apps/relay-ssh.png
%{_datadir}/applications/relay-ssh.desktop
