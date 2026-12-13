# Changelog

## 0.1.1 — unreleased

### Fixed
- **Commands failed when the Pi user's login shell is fish (or another non-bash shell).** Metrics showed zero and files, processes, Docker and services were empty. Commands now run under `/bin/sh` whatever the login shell is.
- Release builds couldn't connect at all ("unreachable"): R8 minification renamed the SSH library's classes.
- Fast commands could lose their output, and command channels were never closed.
- Terminal: duplicated characters when typing with Android keyboards (predictive text / composition).
- GPIO on Raspberry Pi 5 showed only some pins. Wi-Fi signal is now shown in dBm.

### Added
- Raspberry Pi "board" design: PCB hero cards, dot-matrix charts, swipe to reboot/shut down, dark mode.
- Live process monitor, Docker monitor with compose stacks, cron editor and systemd timers.
- Alerts that run on the Pi (CPU, memory, temperature, disk, swap, load) via ntfy, Telegram or webhooks.
- Host-key pinning (Android); sudo passwords never put on a command line.
- Demo fleet (`pimanager://demo-fleet`); signed APK releases built by GitHub Actions.

## 0.1.0

First public build.
