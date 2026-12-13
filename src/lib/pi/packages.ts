import { q } from '../shell';
import type { Connection } from '../ssh/connection';

export interface Upgradable {
  name: string;
  newVersion: string;
  currentVersion: string;
  origin: string;
}

export function parseUpgradable(out: string): Upgradable[] {
  const list: Upgradable[] = [];
  for (const line of out.split('\n')) {
    // "openssl/stable-security 3.0.15-1~deb12u1 arm64 [upgradable from: 3.0.14-1~deb12u2]"
    const m = line.match(/^(\S+?)\/(\S+)\s+(\S+)\s+\S+\s+\[upgradable from:\s*([^\]]+)\]/);
    if (m) list.push({ name: m[1], origin: m[2], newVersion: m[3], currentVersion: m[4].trim() });
  }
  return list;
}

export async function listUpgradable(conn: Connection): Promise<Upgradable[]> {
  const out = await conn.text('apt list --upgradable 2>/dev/null', { tag: 'apt.upgradable', timeoutMs: 60000 });
  return parseUpgradable(out);
}

export interface PackageHit {
  name: string;
  description: string;
  installed: boolean;
}

export async function searchPackages(conn: Connection, term: string): Promise<PackageHit[]> {
  const out = await conn.text(
    `apt-cache search --names-only ${q(term)} | head -n 60 | while IFS= read -r line; do n=\${line%% - *}; if dpkg-query -W -f='\${Status}' "$n" 2>/dev/null | grep -q 'ok installed'; then echo "1|$line"; else echo "0|$line"; fi; done`,
    { tag: 'apt.search', timeoutMs: 60000, check: false }
  );
  return out
    .split('\n')
    .map((l) => {
      const m = l.match(/^([01])\|(\S+) - (.*)$/);
      return m ? { installed: m[1] === '1', name: m[2], description: m[3] } : null;
    })
    .filter((x): x is PackageHit => x !== null);
}

export const APT = {
  update: 'apt-get update',
  upgrade: 'apt-get update && apt-get -y -o Dpkg::Options::=--force-confold full-upgrade',
  autoremove: 'apt-get -y autoremove && apt-get clean',
  install: (pkg: string) => `apt-get install -y ${q(pkg)}`,
  remove: (pkg: string) => `apt-get remove -y ${q(pkg)}`,
  upgradeOne: (pkg: string) => `apt-get install -y --only-upgrade ${q(pkg)}`,
  eeprom: 'rpi-eeprom-update -a',
};

export async function rebootRequired(conn: Connection): Promise<boolean> {
  return (await conn.text('[ -f /var/run/reboot-required ] && echo yes || echo no', { tag: 'apt.rebootRequired' })) === 'yes';
}
