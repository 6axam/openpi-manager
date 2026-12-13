import { q } from '../shell';
import type { Connection } from '../ssh/connection';

/**
 * Raspberry Pi OS ships `raspi-config nonint` for scripting. Note the
 * inverted convention: get_* prints 0 when ENABLED, and do_* takes 0 to enable.
 */
export interface PiInterface {
  id: string;
  label: string;
  description: string;
  get: string;
  set: string;
}

export const INTERFACES: PiInterface[] = [
  { id: 'ssh', label: 'SSH', description: 'Remote shell access (disabling it will disconnect this app!)', get: 'get_ssh', set: 'do_ssh' },
  { id: 'vnc', label: 'VNC', description: 'Remote desktop via RealVNC / wayvnc', get: 'get_vnc', set: 'do_vnc' },
  { id: 'i2c', label: 'I²C', description: 'I2C bus on GPIO 2/3', get: 'get_i2c', set: 'do_i2c' },
  { id: 'spi', label: 'SPI', description: 'SPI bus on GPIO 7–11', get: 'get_spi', set: 'do_spi' },
  { id: 'serial', label: 'Serial port', description: 'Hardware UART on GPIO 14/15', get: 'get_serial_hw', set: 'do_serial_hw' },
  { id: 'onewire', label: '1-Wire', description: '1-Wire bus on GPIO 4', get: 'get_onewire', set: 'do_onewire' },
  { id: 'rgpio', label: 'Remote GPIO', description: 'pigpio daemon network access', get: 'get_rgpio', set: 'do_rgpio' },
];

export async function hasRaspiConfig(conn: Connection): Promise<boolean> {
  return (await conn.text('command -v raspi-config >/dev/null && echo yes || echo no', { tag: 'config.has' })) === 'yes';
}

export async function readInterfaces(conn: Connection): Promise<Record<string, boolean | null>> {
  const script = INTERFACES.map((i) => `echo "${i.id}=$(raspi-config nonint ${i.get} 2>/dev/null)"`).join('; ');
  const out = await conn.text(script, { sudo: true, tag: 'config.interfaces' });
  const res: Record<string, boolean | null> = {};
  for (const i of INTERFACES) {
    const v = out.match(new RegExp(`${i.id}=(\\d*)`))?.[1];
    res[i.id] = v === '0' ? true : v === '1' ? false : null;
  }
  return res;
}

export async function setInterface(conn: Connection, id: string, enabled: boolean) {
  const i = INTERFACES.find((x) => x.id === id);
  if (!i) throw new Error('Unknown interface');
  await conn.run(`raspi-config nonint ${i.set} ${enabled ? 0 : 1}`, { sudo: true, tag: 'config.set', timeoutMs: 60000 });
}

export async function setHostname(conn: Connection, hostname: string) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9-]{0,62}$/.test(hostname)) throw new Error('Invalid hostname (letters, digits and dashes only)');
  await conn.run(`raspi-config nonint do_hostname ${q(hostname)} 2>/dev/null || hostnamectl set-hostname ${q(hostname)}`, {
    sudo: true,
    tag: 'config.hostname',
  });
}

export async function getTimezone(conn: Connection): Promise<string> {
  return conn.text("timedatectl show -p Timezone --value 2>/dev/null || cat /etc/timezone", { tag: 'config.tz' });
}

export async function setTimezone(conn: Connection, tz: string) {
  await conn.run(`timedatectl set-timezone ${q(tz)}`, { sudo: true, tag: 'config.tz.set' });
}

export async function bootConfigPath(conn: Connection): Promise<string> {
  return conn.text('[ -f /boot/firmware/config.txt ] && echo /boot/firmware/config.txt || echo /boot/config.txt', {
    tag: 'config.bootpath',
  });
}

/** Install our public key into ~/.ssh/authorized_keys (idempotent). */
export async function installPublicKey(conn: Connection, publicKey: string) {
  const key = publicKey.trim();
  if (!/^(ssh-|ecdsa-)/.test(key)) throw new Error('Not an OpenSSH public key');
  await conn.run(
    `mkdir -p ~/.ssh && chmod 700 ~/.ssh && touch ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys && (grep -qxF ${q(key)} ~/.ssh/authorized_keys || printf '%s\\n' ${q(key)} >> ~/.ssh/authorized_keys)`,
    { tag: 'keys.install' }
  );
}
