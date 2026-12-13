import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { loadProprietary } from './index';

type NotificationsModule = typeof import('expo-notifications');

// eslint-disable-next-line @typescript-eslint/no-require-imports
const notifications = () => loadProprietary<NotificationsModule>(() => require('expo-notifications'));

const projectId = (): string | undefined => Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;

/** Native push is available: official build, module linked, Expo project configured, real device. */
export function pushAvailable(): boolean {
  return Platform.OS !== 'web' && !!notifications() && !!projectId();
}

const CHANNEL = 'alerts';

async function ensureChannel(N: NotificationsModule) {
  if (Platform.OS !== 'android') return;
  await N.setNotificationChannelAsync(CHANNEL, {
    name: 'Device alerts',
    description: 'High temperature, CPU, memory or disk alerts from your Raspberry Pis',
    importance: N.AndroidImportance.HIGH,
    lightColor: '#C51A4A',
    vibrationPattern: [0, 250, 150, 250],
  });
}

/**
 * Ask for permission and return this phone's Expo push token. The Pi uses it to
 * send alerts straight to OpenPi Manager via Expo's push service.
 */
export async function getPushToken(): Promise<string> {
  const N = notifications();
  const id = projectId();
  if (!N || !id) throw new Error('Push notifications are only available in the official app builds.');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Device = require('expo-device') as typeof import('expo-device');
  if (!Device.isDevice) throw new Error('Push notifications need a physical device (not an emulator).');
  await ensureChannel(N);
  let { status } = await N.getPermissionsAsync();
  if (status !== 'granted') status = (await N.requestPermissionsAsync()).status;
  if (status !== 'granted') throw new Error('Notification permission was denied. Enable it in system settings.');
  return (await N.getExpoPushTokenAsync({ projectId: id })).data;
}

/**
 * Show alerts while the app is open and route taps to the device's Alerts
 * screen. Returns a cleanup function.
 */
export function setupNotificationHandling(openDevice: (deviceId: string) => void): () => void {
  const N = notifications();
  if (!N) return () => {};
  N.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
  ensureChannel(N).catch(() => {});
  const handle = (r: import('expo-notifications').NotificationResponse | null) => {
    const id = r?.notification.request.content.data?.deviceId;
    if (typeof id === 'string') openDevice(id);
  };
  const sub = N.addNotificationResponseReceivedListener(handle);
  // App launched by tapping a notification.
  N.getLastNotificationResponseAsync().then(handle).catch(() => {});
  return () => sub.remove();
}
