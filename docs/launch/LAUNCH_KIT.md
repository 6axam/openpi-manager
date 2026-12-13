# Launch kit

Maintainer notes and post drafts for launching OpenPi Manager. Adjust the tone to your own voice. Posts that sound like a person do much better than marketing copy.

## Before posting (checklist)

- [ ] Publish a release with the latest fixes (`v0.1.1`). The current public `v0.1.0` has the fish-shell bug.
- [ ] Install the release APK on a phone and test it against a real Pi.
- [ ] Repo **Settings → General → Social preview**: upload `docs/assets/social-card.png`. This is the image X and Reddit show for the link.
- [ ] Repo **About** (⚙️ next to "About"): description *"Free & open-source Raspberry Pi manager for your phone — over plain SSH"*, website `https://gd03.me/work/openpi-manager`, topics `raspberry-pi`, `ssh`, `android`, `react-native`, `expo`, `homelab`, `self-hosted`, `docker`, `open-source`.
- [x] Privacy policy and terms are live at `https://gd03.me/work/openpi-manager/privacy` and `/terms` (the app links to both).
- [ ] Turn on **Issues** and, optionally, **Discussions**; pin a "Feedback & feature requests" discussion.
- [ ] Block out time to reply to comments for the first few hours. That's what makes posts rise.

Images to attach are in `docs/assets/` (`hero.png`, `features.png`, `dark-mode.png`) and `docs/screenshots/framed/`. A short screen recording (home → dashboard → terminal → Docker, about 20 s) performs best. Record it with `adb shell screenrecord /sdcard/demo.mp4` on the demo fleet (`pimanager://demo-fleet`).

## Reddit

Read each subreddit's rules first. Most allow one post per project, and some want a specific flair or a self-post (text) rather than a bare link. Post to one subreddit at a time, a few hours apart, not all at once.

### r/raspberry_pi (flair: *Show-and-Tell* or similar)

**Title:** I got tired of Pi manager apps charging a subscription to show CPU temperature, so I built a free, open-source one

**Body:**

> Every "Raspberry Pi manager" app I tried put basic things like temperature, restarting a service or opening a terminal behind a subscription. So I built **OpenPi Manager**: free, MIT-licensed, and it works over plain SSH, with nothing to install on the Pi.
>
> What it does:
> - Live dashboard: CPU, SoC temp, memory, storage, network, and **under-voltage/throttling warnings**
> - A real terminal (htop/nano/vim work, with Ctrl/Esc/arrow keys)
> - Live process monitor, Docker containers grouped by compose stack, services, logs
> - **Cron editor**, GPIO header, apt updates with live output, Wi-Fi scan/join
> - **Alerts that run on the Pi itself**, so you get high-temp/disk-full notifications via ntfy/Telegram even when your phone is off
>
> Security stuff I cared about: passwords/keys stay in the Android Keystore, SSH host keys are pinned, and sudo passwords never touch a command line.
>
> Android APK is on GitHub (iOS/Play/F-Droid coming): https://github.com/gd03champ/open-pi-manager
>
> It's early, so I'd love feedback on what breaks on your setup. Tested on a Pi 5 running Trixie (with fish as the login shell, which found a fun bug).

### r/selfhosted

**Title:** OpenPi Manager: a free, open-source phone app to monitor and manage your Pis/Linux boxes over SSH (no agent, alerts run on the box)

**Body:** Focus on *no agent, no cloud, nothing listens on a port*, Docker stack monitoring, alerts via **ntfy** (self-hostable) or webhooks, and Tailscale access. Keep the feature list short and link the README.

### r/homelab

**Title:** Made a free app to keep an eye on my Pi fleet from my phone: live stats, Docker stacks, alerts via ntfy

**Body:** Lead with the fleet view screenshot (`01-home`), mention multi-board, Tailscale, and alerts that work while the phone is off.

### r/opensource / r/coolgithubprojects

**Title:** OpenPi Manager: MIT-licensed Raspberry Pi manager app (Expo/React Native, SSH, no tracking)

**Body:** Mention the FOSS/official build split (F-Droid-clean builds), the tests (shell quoting verified under fish/bash/zsh/dash, alert script tested end-to-end), and that contributions are welcome.

### r/androidapps (flair: *Dev*)

Follow their self-promo format. Free, no ads, no account, APK on GitHub.

### Replying to common comments

- **"Why not just use Termux/JuiceSSH?"** Those are great terminals. This adds dashboards, Docker, processes, cron and alerts built around the Pi, and it's free.
- **"Is it safe to install an APK from GitHub?"** It's built by GitHub Actions from the public repo. Releases include SHA-256 checksums and the signing-certificate fingerprint.
- **"iOS?"** Coming. It's Expo, so it runs on iOS. App Store review and host-key pinning on iOS are the blockers.
- **"Does it need root / an agent?"** No. Plain SSH. Alerts are optional: one script and a cron entry for your user.

## X (Twitter) thread

**1/** (attach `hero.png` or the screen recording)
> I got tired of Raspberry Pi apps charging a subscription to show me CPU temperature 🙃
>
> So I built OpenPi Manager: a free, open-source Pi manager for your phone.
>
> No subscription. No account. Nothing to install on the Pi. Just SSH. 🧵

**2/** (attach `02-dashboard` + `03-dashboard-bento`)
> Live dashboard: CPU, SoC temp, memory, storage, network, and under-voltage/throttling warnings.
>
> Styled like the board itself 🟩 PCB cards, gold pins, dot-matrix charts.

**3/** (attach `19-terminal`)
> A real terminal: htop, nano and vim work, with Ctrl/Esc/arrow keys and one-tap saved commands.

**4/** (attach `07-docker` + `08-container`)
> Docker, done properly: compose stacks, live CPU/mem per container, logs, health checks, shell into a container.

**5/** (attach `12-alerts`)
> Alerts that run ON the Pi: high temp, disk full, CPU, memory. They reach your phone via ntfy/Telegram/webhooks even when it's off. No cloud in between.

**6/** (attach `05-processes` + `13-cron`)
> Plus: live process monitor, services, logs, a cron editor with plain-English schedules, GPIO, apt updates, Wi-Fi.

**7/**
> Secrets stay in the Android Keystore, SSH host keys are pinned, and sudo passwords never touch a command line.
>
> MIT licensed. Android APK now, iOS/Play/F-Droid soon.
>
> ⭐ https://github.com/gd03champ/open-pi-manager
>
> #RaspberryPi #homelab #selfhosted #opensource

Tags worth adding to a reply or the last post: @Raspberry_Pi, @RaspberryPi.

## Hacker News (optional)

**Title:** Show HN: OpenPi Manager – free, open-source Raspberry Pi manager app over SSH

The first comment should explain *how it works* (no agent, POSIX-sh commands base64-wrapped to survive any login shell, alerts as a cron script, host-key pinning via a patched JSch). HN readers appreciate the details and the honesty about limitations, such as no host-key pinning on iOS yet.
