/**
 * Opt-in, anonymous telemetry for official builds only (Firebase Analytics +
 * Crashlytics). FOSS builds contain none of this code (see metro.config.js).
 *
 * Collection is disabled at the native level by default (firebase.json) and is
 * only switched on after the user agrees. We never send hostnames, IPs,
 * usernames, commands or any device data — only screen names (with ids
 * stripped), app version and crash stack traces.
 */
import { loadProprietary } from './index';

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports */
const analyticsMod = () => loadProprietary<any>(() => require('@react-native-firebase/analytics'));
const crashlyticsMod = () => loadProprietary<any>(() => require('@react-native-firebase/crashlytics'));

export function telemetryAvailable(): boolean {
  return !!analyticsMod() || !!crashlyticsMod();
}

let analyticsOn = false;
let crashOn = false;

export async function applyTelemetryConsent(consent: { analytics: boolean; crashReports: boolean }) {
  analyticsOn = consent.analytics;
  crashOn = consent.crashReports;
  try {
    const a = analyticsMod();
    if (a?.getAnalytics) await a.setAnalyticsCollectionEnabled(a.getAnalytics(), consent.analytics);
  } catch {}
  try {
    const c = crashlyticsMod();
    if (c?.getCrashlytics) await c.setCrashlyticsCollectionEnabled(c.getCrashlytics(), consent.crashReports);
  } catch {}
}

/** "/device/3f2a…/files" → "/device/[id]/files" — never send identifiers. */
export function anonymizePath(path: string): string {
  return path.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '[id]').replace(/\/demo(\/|$)/, '/[id]$1');
}

export function logScreen(path: string) {
  if (!analyticsOn) return;
  try {
    const a = analyticsMod();
    const name = anonymizePath(path);
    a?.logScreenView?.(a.getAnalytics(), { screen_name: name, screen_class: name });
  } catch {}
}

/** Feature usage counters, e.g. logFeature('alerts_enabled'). No parameters with user data. */
export function logFeature(name: string) {
  if (!analyticsOn) return;
  try {
    const a = analyticsMod();
    a?.logEvent?.(a.getAnalytics(), name.replace(/[^a-z0-9_]/gi, '_').slice(0, 40));
  } catch {}
}

export function recordError(e: unknown) {
  if (!crashOn) return;
  try {
    const c = crashlyticsMod();
    c?.recordError?.(c.getCrashlytics(), e instanceof Error ? e : new Error(String(e)));
  } catch {}
}
