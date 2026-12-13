# Privacy Policy — OpenPi Manager

_Last updated: 2026-12-13_

OpenPi Manager is a free, open-source app (MIT) for managing your own devices over SSH. It has no accounts and no ads, and the developer runs no servers.

## Data that stays on your phone

Device names, host names and IP addresses, usernames, passwords, SSH keys, saved commands and settings are stored only on your phone. Passwords, private keys and passphrases go in the system keychain (iOS Keychain / Android Keystore). None of it is sent to the developer.

The app only connects to the devices you add, using SSH.

## Data stored on your Raspberry Pi

If you turn on **Alerts**, the app saves your alert rules and the notification settings you chose on your own device, in files only your user can read. These settings can include an ntfy topic, a Telegram bot token, a webhook URL or a push token. Your device sends notifications directly to the services you picked.

## Push notifications (official app only)

If you enable "This phone" for alerts, the app creates an Expo push token for your phone and saves it on your Raspberry Pi. When an alert fires, your Pi sends the alert text (e.g. "High temperature: 81 °C on raspberrypi") to Expo's push service, which delivers it through Google Firebase Cloud Messaging or Apple Push Notification service. See [Expo's privacy policy](https://expo.dev/privacy).

## Anonymous statistics and crash reports (official app only, opt-in)

These are **off by default**. They're only enabled if you agree, on first launch or under Settings → Privacy. They use Google Firebase Analytics and Crashlytics.

- **Usage statistics**: which screens are opened (identifiers removed), app version, device model and OS version. Advertising ID collection is disabled.
- **Crash reports**: crash stack traces, app version, device model and OS version.

Host names, IP addresses, usernames, commands, file names and device output are **never** collected. You can turn either option off at any time. See [Google's privacy policy](https://policies.google.com/privacy).

Builds from F-Droid or from source contain no analytics, crash-reporting or push code.

## Contact

Open an issue at https://github.com/gd03champ/open-pi-manager/issues or see https://gd03.me/work/openpi-manager.

This policy is published at https://gd03.me/work/openpi-manager/privacy.
