# 🍓 OpenPi Manager

**Website:** [gd03.me/openpi-manager](https://gd03.me/openpi-manager) · **Source:** [github.com/gd03champ/open-pi-manager](https://github.com/gd03champ/open-pi-manager)

**A free, open-source Raspberry Pi manager for Android and iOS.** No subscriptions, accounts or tracking, and nothing to install on your Pi. It all runs over plain SSH.

Built with Expo (SDK 58) and React Native.

## Features

| | |
|---|---|
| **Dashboard** | Live CPU (total + per core), memory, swap, temperature, clock speed, core voltage, disk, network throughput, sparkline history, uptime and load. Warns about **under-voltage / throttling** (`vcgencmd get_throttled`). |
| **Terminal** | Full xterm.js terminal (colors, `htop`, `nano`, `vim`) with an extra-keys bar (Esc, Tab, Ctrl, Alt, arrows, PgUp/PgDn), paste, font size, and one-tap saved commands. Works offline. |
| **Files** | Browse, create, rename, copy/move, chmod, delete, compress/extract, search, **upload from / download to the phone**, built-in text editor, root mode (sudo). |
| **Services** | systemd services: start, stop, restart, reload, enable/disable at boot, status and journal logs. Shows failed units. |
| **Docker** | Overview of running containers with total CPU/memory, unhealthy containers flagged, grouping by **compose stack** with stack actions (restart/start/stop all, pull & recreate). Each container gets a **live monitor** (CPU/memory/network charts, block I/O, PIDs, memory limit), its **processes** (`docker top`), filterable logs, inspect info (health checks, ports, mounts, env with secrets masked) and a shell. Images (pull with live output, remove, prune) and `docker system df`. Handles docker group vs sudo automatically. |
| **Processes** | **Live, top-style monitor.** CPU is computed from `/proc` tick deltas, not the lifetime average `ps` shows. Summary of tasks, threads and zombies; sort and filter; tree view. A process detail page has live CPU/RSS charts, cmdline/exe/cwd/open files, listening ports, parent and children, and a link to the owning **systemd service or Docker container**. You can also send signals and renice. |
| **Cron** | Manage user and root crontabs: add/edit/duplicate/delete, enable/disable, name jobs, run now with live output. Includes schedule presets, a plain-English description, next-run preview and warnings (unescaped `%`, cron service stopped). Also lists `/etc/cron.d` entries and **systemd timers**. |
| **Alerts** | Rules for **CPU, memory, temperature, disk, swap and load** (threshold + "for N minutes"). The checks run **on the Pi** every minute, so they work while your phone is off. Notifications go to **ntfy** (free app, no account), **Telegram** or **Discord/Slack/JSON webhooks**, with recovery messages, reminders, history and a test button. |
| **GPIO** | Interactive 40-pin header: read every pin live, toggle outputs, set input pull-up/down. Uses `pinctrl` (Pi 5 / Bookworm) or `raspi-gpio`. |
| **Updates** | Upgradable packages (security updates flagged), apt update / full-upgrade / autoremove with **live output**, search/install/remove packages, bootloader EEPROM update, reboot-required notice. |
| **Network** | Interfaces and addresses, Wi-Fi SSID and signal, **scan and join Wi-Fi** (NetworkManager), ping from the Pi, listening ports. |
| **Logs** | System journal, errors only, current boot, kernel (dmesg), filtering and auto-refresh. |
| **Commands** | Run one-off commands, save snippets (global or per device, optional sudo). |
| **Config** | Toggle SSH, VNC, I²C, SPI, serial, 1-Wire and remote GPIO (`raspi-config nonint`), change hostname and timezone, edit `config.txt` / `fstab`, edit crontab. |
| **Power** | Reboot and shut down. |
| **Security** | Passwords and private keys live only in the iOS Keychain / Android Keystore. Generate Ed25519/ECDSA/RSA keys and install them on a Pi with one tap. SSH host key pinning on Android. Optional biometric app lock. See [How it works & security](#how-it-works--security). |
| **Demo device** | A simulated Pi 5, so you can explore every screen without hardware. |

## Download

Get the latest APK from [GitHub Releases](https://github.com/gd03champ/open-pi-manager/releases/latest). Pick `arm64-v8a` for almost any modern phone.

## Getting started

```bash
git clone https://github.com/gd03champ/open-pi-manager.git && cd open-pi-manager
npm install          # also applies patches/ and builds the offline terminal bundle
npx expo run:android # or: npx expo run:ios
```

SSH needs native code, so **Expo Go isn't enough**. Use a development build (`npx expo run:*` or `eas build --profile development`). Expo Go and web can still run the UI against the demo device.

On the Pi, enable SSH (Raspberry Pi Imager → OS customisation, or `sudo raspi-config` → Interface Options → SSH) and add the device by IP or `hostname.local`.

### sudo

Admin actions use `sudo -n`, which works out of the box for the default Raspberry Pi OS user (passwordless sudo). If your user needs a password, turn on **Use password for sudo** for that device. The password is then typed into a private terminal session only when sudo asks for it (details below).

### Builds

There are two flavors. **foss** (the default, used by F-Droid and source builds) contains no Google or Firebase code. **official** (store builds) adds native push notifications and opt-in Firebase analytics and crash reports. See [BUILDING.md](BUILDING.md).

## How it works & security

- **No agent.** OpenPi Manager is an SSH client. Every screen runs a small shell script over one shared SSH connection and parses the text output. It installs nothing unless you turn on **Alerts**, which adds one shell script plus a cron entry in your user account (`~/.local/share/pi-manager/alerts.sh`). Nothing listens on a port.
- **Polling only while you look.** Live screens poll every 2–10 seconds while they're open and the app is in the foreground. Nothing runs in the background on the phone, which is why alerts are evaluated on the Pi.
- **Secrets on the phone.** Passwords, private keys and passphrases are stored only in the iOS Keychain / Android Keystore (this device only, when unlocked, never in backups). Generated private keys never leave the phone.
- **Host keys.** On Android the Pi's SSH fingerprint is shown on first connect (trust on first use) and checked during the key exchange on every later connect, before any credential is sent. A changed key blocks the connection. On iOS the bundled precompiled SSH library accepts any host key for now. Prefer key authentication on untrusted networks.
- **sudo passwords never appear on a command line.** The command is staged in a private, self-deleting temp file and run with `sudo -S` in a dedicated terminal session. The password is typed only when sudo prompts, so it never appears in `ps` or shell history.
- **Alert secrets.** Notification tokens and URLs are stored on the Pi, readable only by you, because the Pi sends alerts itself. They reach `curl` via stdin, never as arguments.
- **No accounts, no ads.** FOSS builds contain no tracking code. Official builds ask once whether to share anonymous usage statistics and crash reports (off by default). See [PRIVACY.md](PRIVACY.md).

## Architecture

```
src/
  app/                    Expo Router screens (one file per screen)
    device/[deviceId]/    per-device tools
  components/             UI kit, charts, dialogs/toasts
  lib/
    ssh/transport.ts      Transport interface
    ssh/nativeTransport   native SSH (@speedshield/react-native-ssh-sftp: JSch / Citadel)
    ssh/demoTransport     simulated Raspberry Pi
    ssh/connection.ts     exit codes, sudo, concurrency, timeouts, live streaming over a PTY
    ssh/manager.ts        connection pool + status
    pi/*.ts               one module per feature: shell commands + pure parsers
    store/                persisted state (AsyncStorage) + secrets (SecureStore)
  theme/
  lib/pi/alerts.ts        generates the on-device alert script (POSIX sh + curl)
patches/                  Android fix: stream shell output in chunks (not lines), PTY size, UTF-8 input
scripts/build-xterm.mjs   inlines xterm.js into the terminal WebView
```

Each feature is a small `lib/pi/*.ts` module that builds a shell command and parses its output with a pure function, so it's easy to add features and to test them. Every command gets a `tag` that the demo transport uses to return realistic output.

## Development

```bash
npm test             # parser, quoting & connection tests (node:test via tsx)
npm run typecheck
npx expo start       # dev server (use the dev client build)
```

Note: `expo-doctor` reports `expo-modules-core` as a missing peer of the SSH library. It's provided by `expo` itself, and Expo advises against installing it directly, so you can ignore that warning.

## Roadmap ideas

- LAN discovery (mDNS / port scan) for adding devices
- Alerts for services/containers going down and device-offline detection (needs an external checker)
- Home-screen widgets
- Multiple terminal tabs, SFTP folder sync
- Camera preview, Wake-on-LAN, Tailscale integration
- Host-key verification on iOS (needs the upstream SSH module to expose Citadel's host key validator)

## Contributing

PRs are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT
