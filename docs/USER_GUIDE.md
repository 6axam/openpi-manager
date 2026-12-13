# OpenPi Manager — User guide

- [1. Install](#1-install)
- [2. Prepare your Pi](#2-prepare-your-pi)
- [3. Add a board](#3-add-a-board)
- [4. Use SSH keys instead of passwords](#4-use-ssh-keys-instead-of-passwords)
- [5. sudo](#5-sudo)
- [6. Alerts](#6-alerts)
- [7. Access your Pi from anywhere](#7-access-your-pi-from-anywhere)
- [8. Tour of the tools](#8-tour-of-the-tools)
- [9. Troubleshooting](#9-troubleshooting)

## 1. Install

**Android:** download the latest APK from [GitHub Releases](https://github.com/gd03champ/open-pi-manager/releases/latest).

| File | Use it for |
|---|---|
| `…-arm64-v8a.apk` | almost every phone made in the last ~6 years |
| `…-armeabi-v7a.apk` | older 32-bit phones |
| `…-universal.apk` | when unsure (bigger) |

Open the file on your phone and allow "Install unknown apps" for your browser or file manager. Updates from GitHub install over the previous version and keep your boards.

**Verify a download (optional):** compare its SHA-256 with `SHA256SUMS.txt` in the release, and the signing-certificate fingerprint with the one in the release notes.

Google Play, F-Droid and App Store listings are coming.

**Just looking?** Tap **Demo** on the home screen to explore a simulated board.

## 2. Prepare your Pi

All you need is SSH:

- **New SD card:** in Raspberry Pi Imager, click ⚙️ (OS customisation) → *Services* → **Enable SSH**, and set a username and password.
- **Existing Pi:** run `sudo raspi-config` → *Interface Options* → *SSH* → Enable. Or run `sudo systemctl enable --now ssh`.

Find its address with `hostname -I` on the Pi, or check your router. `raspberrypi.local` (or `<hostname>.local`) usually works on home networks too.

## 3. Add a board

1. Tap **Add board**.
2. Enter the **host** (IP or `name.local`), **port** (22) and **username**.
3. Choose **Password** or **SSH key**.
4. Tap **Test connection**. On first connect you'll see the Pi's **SSH fingerprint**. To verify it, run this on the Pi and compare:
   ```bash
   ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
   ```
5. Tap **Add device**.

The fingerprint is remembered. If it ever changes, OpenPi Manager refuses to connect, because that can mean someone is intercepting the connection. If you simply reinstalled the Pi's OS, edit the board and tap **Reset** next to the fingerprint.

## 4. Use SSH keys instead of passwords

Keys are more secure and work even if you disable password login on the Pi.

1. Home → 🔑 **SSH keys** → **Generate** (Ed25519 recommended).
2. Open the key → **Install on a device** → pick your board. The public key is added to `~/.ssh/authorized_keys`, and the app offers to switch that board to key login.
3. Optional, for extra hardening: disable SSH password logins on the Pi.

You can also **import** an existing private key (OpenSSH or PEM format, with or without a passphrase).

The private key never leaves your phone. It's stored in the Android Keystore or iOS Keychain.

## 5. sudo

Admin actions (services, updates, Docker without the `docker` group, reboot, config) use `sudo`.

- **Default Raspberry Pi OS users** have passwordless sudo, so it just works.
- **If your user needs a password**, edit the board and turn on **Use password for sudo**. The password is typed into a private terminal session only when sudo asks for it. It's never put on a command line, so it can't show up in `ps` or shell history.

## 6. Alerts

Get notified about high temperature, CPU, memory, disk, swap or load, **even while your phone is off**. The checks run on the Pi itself, every minute, from your user's crontab.

1. Open a board → **Alerts**.
2. Adjust the rules. Each has a threshold and a **for N minutes** setting that ignores short spikes.
3. Choose how to be notified:
   - **ntfy** (recommended, free, no account): install the ntfy app ([Android](https://play.google.com/store/apps/details?id=io.heckel.ntfy) / [F-Droid](https://f-droid.org/packages/io.heckel.ntfy/) / [iOS](https://apps.apple.com/app/ntfy/id1625396347)). Turn on ntfy in OpenPi Manager, copy the generated topic, and subscribe to it in the ntfy app.
   - **Telegram:** create a bot with @BotFather, then paste its token and your chat id.
   - **Webhook:** Discord, Slack or any JSON endpoint (Home Assistant, n8n…).
4. Tap **Enable monitoring**, then **Send test**.

You'll get alerts like **Home Lab: High temperature**, *"High temperature: 81.5°C (threshold > 75°C) on homelab"*, plus a "resolved" message when things recover, and optional reminders while an alert is still firing. The alert history is shown in the app.

**On the Pi**, the setup lives in `~/.local/share/pi-manager/alerts.sh` (script) and `~/.config/pi-manager/alerts.json` (settings, readable only by you). To remove it completely, tap **Turn off** and delete those two files.

## 7. Access your Pi from anywhere

OpenPi Manager connects wherever SSH can reach your Pi:

- **Tailscale** (easiest): install it on the Pi (`curl -fsSL https://tailscale.com/install.sh | sh && sudo tailscale up`) and on your phone, then add the board using its Tailscale IP (`100.x.y.z`).
- **WireGuard or another VPN:** same idea.
- **Port forwarding:** possible, but if you expose SSH to the internet, use key authentication only.

## 8. Tour of the tools

| Tool | What you can do |
|---|---|
| **Dashboard** | Live CPU, temperature, memory, storage, network. Under-voltage/throttling warnings. Swipe to reboot or shut down. |
| **Terminal** | Full terminal with Ctrl/Alt/Esc/arrow keys and ⚡ saved commands. Use **⋮ → Fit terminal size** after rotating. |
| **Processes** | Live CPU per process, tree view, details (open files, ports, owning service or container), stop/kill/renice. |
| **Docker** | Stacks, live per-container stats, in-container processes, logs, inspect, shell, pull/prune images. |
| **Services** | systemd units: start/stop/restart/enable, status and logs. |
| **Files** | Browse, edit, upload/download, chmod, archive, search. 🛡 enables root mode. |
| **Schedules** | Cron jobs for your user and root, presets, next runs, run now. systemd timers. |
| **Updates** | Upgradable packages, upgrade with live output, search and install, EEPROM update. |
| **Network** | Interfaces, Wi-Fi scan/join, ping, listening ports. |
| **GPIO** | Live 40-pin header: toggle outputs, set inputs and pulls. |
| **Logs** | System journal, errors, this boot, kernel. |
| **Board config** | SSH/VNC/I²C/SPI/serial/1-Wire toggles, hostname, timezone, `config.txt`, `fstab`. |

## 9. Troubleshooting

| Symptom | Fix |
|---|---|
| **"Unreachable" / timed out** | The phone must be on the same network (Wi-Fi, not mobile data) or connected via VPN/Tailscale. Check the IP with `hostname -I`. |
| **"Connection refused"** | SSH isn't running: `sudo systemctl enable --now ssh`. |
| **"Authentication failed"** | Wrong username or password, or the key isn't installed. Try logging in with any SSH client to confirm. |
| **"HOST KEY CHANGED"** | If you reinstalled the Pi's OS: edit the board → host key → **Reset**. If not, be careful, as something may be intercepting the connection. |
| **"sudo needs a password"** | Turn on **Use password for sudo** in the board settings. |
| **Docker says "not installed"** | Install Docker on the Pi: `curl -fsSL https://get.docker.com \| sh`. |
| **Alerts never arrive** | Use **Send test**. Check that `curl` is installed (`sudo apt install curl`) and the cron service is running (`systemctl status cron`). |
| **GPIO shows "tools not found"** | Newer Raspberry Pi OS includes `pinctrl`. On older systems run `sudo apt install raspi-gpio`. |

Still stuck? [Open an issue](https://github.com/gd03champ/open-pi-manager/issues). Include the error text, your Pi model and OS version (`cat /etc/os-release`).
