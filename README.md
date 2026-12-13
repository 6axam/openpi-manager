<p align="center">
  <img src="docs/assets/hero.png" alt="OpenPi Manager — your Raspberry Pi, in your pocket" width="100%" />
</p>

<h1 align="center">OpenPi Manager</h1>

<p align="center">
  <b>A free, open-source Raspberry Pi manager for your phone.</b><br/>
  Live stats, terminal, files, Docker, processes, services, cron and alerts, all over plain SSH.<br/>
  No subscription. No account. Nothing to install on the Pi.
</p>

<p align="center">
  <a href="https://github.com/gd03champ/open-pi-manager/releases/latest"><img alt="Download APK" src="https://img.shields.io/github/v/release/gd03champ/open-pi-manager?label=Download%20APK&logo=android&color=22B35E&style=for-the-badge"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-0F3B2B?style=for-the-badge"></a>
  <a href="https://github.com/gd03champ/open-pi-manager/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/gd03champ/open-pi-manager/ci.yml?branch=main&label=tests&style=for-the-badge"></a>
</p>

<p align="center">
  <a href="#-features">Features</a> ·
  <a href="#-quick-start">Quick start</a> ·
  <a href="#-how-it-works">How it works</a> ·
  <a href="#-security--privacy">Security</a> ·
  <a href="#-faq">FAQ</a> ·
  <a href="docs/USER_GUIDE.md">User guide</a> ·
  <a href="https://gd03.me/work/openpi-manager">Website</a> ·
  <a href="https://gd03.me/work/openpi-manager/privacy">Privacy</a> ·
  <a href="https://gd03.me/work/openpi-manager/terms">Terms</a>
</p>

---

## Why?

Every Raspberry Pi manager in the app stores puts simple things behind a subscription: seeing your CPU temperature, restarting a service, opening a terminal. **OpenPi Manager does all of it for free, forever, and the code is right here.**

It talks to your Pi over the SSH you already have. No agent to install, no port to open, no cloud account. Your passwords and keys never leave your phone.

## ✨ Features

<p align="center"><img src="docs/assets/features.png" alt="OpenPi Manager screens" width="100%" /></p>

| | |
|---|---|
| 📊 **Live dashboard** | CPU (total and per core), SoC temperature, memory, storage, network, uptime and load. A dot-matrix CPU chart, and warnings for **under-voltage and throttling**. |
| 🖥️ **Real terminal** | Full xterm terminal: colours, `htop`, `nano`, `vim`. Extra-keys bar (Esc, Tab, Ctrl, Alt, arrows) and one-tap saved commands. Works with bash, zsh and **fish**. |
| 📈 **Process monitor** | Live, `top`-style CPU from `/proc` (not `ps` averages). Tree view, sort and filter, process details with the owning service or container, signals and renice. |
| 🐳 **Docker** | Containers grouped by **compose stack**, live CPU/memory/network per container, in-container processes, logs, health checks, shell into a container, pull and prune images, disk usage. |
| 🔔 **Alerts** | CPU, memory, temperature, disk, swap and load rules. **Checked on the Pi itself**, so they work while your phone is off. Notifications go to ntfy, Telegram or Discord/Slack webhooks. |
| 📁 **Files** | Browse, edit, upload, download, copy, move, chmod, zip/unzip and search. Root mode via sudo. |
| ⚙️ **Services & logs** | systemd start/stop/restart/enable, status, journal, kernel log, errors only. |
| 🗓️ **Cron & timers** | Create and edit cron jobs with presets, a plain-English schedule ("At 02:30 every day"), next-run times and run now. View systemd timers. |
| 🔌 **GPIO** | Interactive 40-pin header: read pins live, toggle outputs, set pull-up/down. Pi 5 (`pinctrl`) and older (`raspi-gpio`). |
| 📦 **Updates** | apt upgrades with **live output**, security updates flagged, package search and install, bootloader EEPROM update. |
| 🌐 **Network** | Interfaces, Wi-Fi signal, **scan and join Wi-Fi**, ping from the Pi, listening ports. |
| 🛠️ **Board config** | Toggle SSH, VNC, I²C, SPI, serial and 1-Wire. Set hostname and timezone, edit `config.txt` and `fstab`. |
| 🔐 **Security** | Keychain/Keystore secrets, SSH key generation and one-tap install, host-key pinning (Android), biometric app lock. [Details](#-security--privacy). |
| 🧪 **Demo fleet** | Try every screen without hardware: the app ships with simulated boards. |

<details>
<summary><b>📸 More screenshots</b></summary>
<br/>

| Dashboard | System health | Process detail | Container monitor |
|:-:|:-:|:-:|:-:|
| <img src="docs/screenshots/framed/03-dashboard-bento.png" width="200"/> | <img src="docs/screenshots/framed/04-dashboard-health.png" width="200"/> | <img src="docs/screenshots/framed/06-process.png" width="200"/> | <img src="docs/screenshots/framed/08-container.png" width="200"/> |
| **Services** | **Updates** | **Network** | **Logs** |
| <img src="docs/screenshots/framed/11-services.png" width="200"/> | <img src="docs/screenshots/framed/15-updates.png" width="200"/> | <img src="docs/screenshots/framed/16-network.png" width="200"/> | <img src="docs/screenshots/framed/17-logs.png" width="200"/> |
| **Editor** | **Board config** | **Add a board** | **Dark mode** |
| <img src="docs/screenshots/framed/10-editor.png" width="200"/> | <img src="docs/screenshots/framed/18-config.png" width="200"/> | <img src="docs/screenshots/framed/20-add-board.png" width="200"/> | <img src="docs/screenshots/framed/21-home-dark.png" width="200"/> |

</details>

<p align="center"><img src="docs/assets/dark-mode.png" alt="Light and dark mode" width="70%" /></p>

## 🆚 Compared to the paid apps

| | OpenPi Manager | Typical "Pi manager" apps |
|---|:-:|:-:|
| Price | **Free, forever** | Subscription for most features |
| Source code | **Open (MIT)** | Closed |
| Agent on the Pi | **None** (plain SSH) | Often required |
| Live stats, terminal, files | ✅ | ✅ / 💰 |
| Docker with per-container monitoring | ✅ | 💰 |
| Alerts while your phone is off | ✅ (runs on the Pi) | 💰 / cloud |
| Cron editor and systemd timers | ✅ | rare |
| Tracking | **None** in FOSS builds | often |

## 🚀 Quick start

1. **Download** the APK from [Releases](https://github.com/gd03champ/open-pi-manager/releases/latest). Pick `arm64-v8a` for almost any modern phone. Open it and allow "Install unknown apps".
2. **Enable SSH on the Pi**, either in Raspberry Pi Imager (⚙️ OS customisation → Services → Enable SSH) or on the Pi with `sudo raspi-config` → Interface Options → SSH.
3. **Add your board** with its IP or `hostname.local`, your username, and a password or key. Tap **Test connection**, confirm the fingerprint, and you're in.

> If your user needs a password for `sudo`, turn on **Use password for sudo** in the board settings. Default Raspberry Pi OS users don't need this.

Google Play, F-Droid and iOS builds are on the way. See the [user guide](docs/USER_GUIDE.md) for SSH keys, alerts and troubleshooting.

## 🧠 How it works

- **No agent.** The app is an SSH client. Each screen runs a small POSIX shell script over one shared SSH connection and parses the text output. Commands are base64-wrapped so they run the same way whatever your login shell is (bash, zsh, fish, dash…).
- **Polling only while you look.** Live screens refresh every few seconds while they're open and the app is in the foreground. Nothing runs on the phone in the background.
- **Alerts run on the Pi.** Turning on alerts installs one small shell script plus a cron entry in your user account (`~/.local/share/pi-manager/`). The Pi checks itself every minute and notifies you directly. No cloud service of ours is involved.

```
src/
  app/                    Expo Router screens
  components/             UI kit, board components (PCB cards, dot-matrix charts), dialogs
  lib/
    ssh/                  transport (native SSH / demo), connection (exit codes, sudo, PTY streaming)
    pi/*.ts               one module per feature: shell command + pure parser (unit-tested)
    store/                persisted state + secrets in Keychain/Keystore
patches/                  fixes to the native SSH library (output, channels, host-key pinning)
```

## 🔒 Security & privacy

- **Secrets stay on your phone.** Passwords, private keys and passphrases are stored only in the Android Keystore or iOS Keychain (this device only, never in backups). Generated private keys never leave the phone.
- **Host keys are verified (Android).** The Pi's SSH fingerprint is shown on first connect and checked during every later key exchange, before any credential is sent. A changed key blocks the connection. On iOS the bundled SSH library doesn't support this yet.
- **sudo passwords never touch a command line.** They're typed into a private terminal session only when sudo prompts, so they can't appear in `ps` or shell history.
- **Alert secrets** (ntfy, Telegram or webhook URLs) live on your Pi, readable only by your user, and reach `curl` via stdin, not as arguments.
- **No tracking** in F-Droid or source builds. Store builds ask once whether to share anonymous crash and usage stats (off by default). See the [privacy policy](https://gd03.me/work/openpi-manager/privacy) and [terms of use](https://gd03.me/work/openpi-manager/terms).

Found a vulnerability? Please open a private security advisory on GitHub instead of a public issue.

## ❓ FAQ

<details><summary><b>Does it work with Raspberry Pi 5 / 4 / 3 / Zero / 400?</b></summary>
Yes. It works with any Pi running Raspberry Pi OS (Bookworm or Trixie), and with most Linux boxes over SSH. Pi-specific features (throttling, GPIO, raspi-config) appear when the tools are present.
</details>

<details><summary><b>Do I need to install anything on the Pi?</b></summary>
No, just SSH. Alerts are optional and only add one script and one cron entry for your user.
</details>

<details><summary><b>My login shell is fish/zsh. Will it work?</b></summary>
Yes. Every command is shipped base64-encoded and runs under <code>/bin/sh</code>, and the test suite checks this under fish, bash, zsh and dash.
</details>

<details><summary><b>Can I use it outside my home network?</b></summary>
Yes, with any way of reaching SSH: Tailscale, WireGuard, a VPN or port forwarding. Tailscale is the easiest: install it on the Pi and the phone, then add the board by its Tailscale IP.
</details>

<details><summary><b>Where is the iOS version?</b></summary>
The app is built with Expo and runs on iOS. App Store builds are coming. Until then you can build it yourself (see <a href="BUILDING.md">BUILDING.md</a>).
</details>

<details><summary><b>Why "unknown apps" / is the APK safe?</b></summary>
GitHub releases are built by GitHub Actions from this repository's code. Every release lists SHA-256 checksums and the signing-certificate fingerprint, so you can verify what you install.
</details>

## 🧑‍💻 Development

```bash
git clone https://github.com/gd03champ/open-pi-manager.git && cd open-pi-manager
npm install                 # applies native patches, builds the offline terminal
npx expo run:android        # or: npx expo run:ios
npm test                    # parsers, shell quoting, sudo flow, alert script e2e (fish/bash/zsh/dash)
```

- **Native SSH:** it needs a development build. Expo Go only runs the demo boards.
- **Build flavors, store builds and GitHub releases:** see [BUILDING.md](BUILDING.md).
- **Marketing images** are regenerated with `scripts/marketing/compose.py`. Screenshots come from the demo fleet (`pimanager://demo-fleet`).

## 🗺️ Roadmap

- [ ] Google Play, F-Droid and App Store releases
- [ ] Native push notifications for alerts (official builds)
- [ ] Metric history (24 h / 7 d) recorded on the Pi
- [ ] LAN discovery of Pis
- [ ] Home-screen widgets
- [ ] Multiple terminal tabs
- [ ] Host-key verification on iOS

Ideas and bugs: [open an issue](https://github.com/gd03champ/open-pi-manager/issues).

## 🤝 Contributing

PRs welcome! Read [CONTRIBUTING.md](CONTRIBUTING.md). The short version: keep shell logic in `src/lib/pi/*` with a pure, tested parser, quote everything with `q()`, and give every command a demo response.

## 📄 License

[MIT](LICENSE). Raspberry Pi is a trademark of Raspberry Pi Ltd. This project is not affiliated with Raspberry Pi Ltd.

<p align="center"><sub>Made with 🌱 by <a href="https://gd03.me">gd03</a>. If it saves you a subscription, a ⭐ helps others find it.</sub></p>
