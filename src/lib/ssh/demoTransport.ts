/**
 * A simulated Raspberry Pi 5. Lets anyone explore every screen without
 * hardware (and lets the UI run in Expo Go / on web during development).
 */
import { baseName, fromBase64, parentPath, toBase64 } from '../shell';
import type { ExecOptions, ShellSession, Transport } from './transport';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Minimal shell word splitter that understands the quoting produced by q(). */
export function shellWords(s: string): string[] {
  const words: string[] = [];
  let cur = '';
  let inWord = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'") {
      const end = s.indexOf("'", i + 1);
      cur += s.slice(i + 1, end < 0 ? undefined : end);
      i = end < 0 ? s.length : end;
      inWord = true;
    } else if (c === '"') {
      let j = i + 1;
      while (j < s.length && s[j] !== '"') {
        if (s[j] === '\\') j++;
        cur += s[j];
        j++;
      }
      i = j;
      inWord = true;
    } else if (/\s/.test(c)) {
      if (inWord) words.push(cur);
      cur = '';
      inWord = false;
    } else {
      cur += c;
      inWord = true;
    }
  }
  if (inWord) words.push(cur);
  return words;
}

interface FsNode {
  type: 'd' | 'f';
  content?: string;
  mtime: number;
  mode: string;
  owner: string;
}

const now = Math.floor(Date.now() / 1000);

function buildFs(): Map<string, FsNode> {
  const fs = new Map<string, FsNode>();
  const dir = (p: string, owner = 'root') => fs.set(p, { type: 'd', mtime: now - 86400 * 3, mode: '755', owner });
  const file = (p: string, content: string, owner = 'pi', mode = '644') =>
    fs.set(p, { type: 'f', content, mtime: now - Math.floor(Math.random() * 86400 * 30), mode, owner });
  ['/', '/bin', '/boot', '/boot/firmware', '/etc', '/home', '/opt', '/tmp', '/usr', '/var', '/var/log'].forEach((d) => dir(d));
  ['/home/pi', '/home/pi/Documents', '/home/pi/projects', '/home/pi/projects/weather-station', '/home/pi/.ssh'].forEach((d) => dir(d, 'pi'));
  file('/home/pi/.bashrc', '# ~/.bashrc\nexport PATH="$HOME/.local/bin:$PATH"\nalias ll="ls -alF"\n');
  file('/home/pi/notes.txt', 'Shopping list for the lab:\n- 2x DS18B20 sensors\n- 4.7k resistors\n- USB-C PSU (27W)\n');
  file(
    '/home/pi/projects/weather-station/sensor.py',
    'import time\nfrom w1thermsensor import W1ThermSensor\n\nsensor = W1ThermSensor()\nwhile True:\n    print(f"{sensor.get_temperature():.1f} °C")\n    time.sleep(5)\n'
  );
  file('/home/pi/projects/weather-station/README.md', '# Weather station\n\nLogs temperature every 5 seconds.\n');
  file(
    '/home/pi/docker-compose.yml',
    'services:\n  homeassistant:\n    image: ghcr.io/home-assistant/home-assistant:stable\n    network_mode: host\n    restart: unless-stopped\n  pihole:\n    image: pihole/pihole:latest\n    restart: unless-stopped\n'
  );
  file('/home/pi/.ssh/authorized_keys', '', 'pi', '600');
  file('/etc/hostname', 'demo-pi\n', 'root');
  file('/etc/hosts', '127.0.0.1\tlocalhost\n127.0.1.1\tdemo-pi\n', 'root');
  file(
    '/boot/firmware/config.txt',
    '# For more options see https://rpf.io/configtxt\ndtparam=audio=on\ncamera_auto_detect=1\ndisplay_auto_detect=1\nauto_initramfs=1\ndtoverlay=vc4-kms-v3d\nmax_framebuffers=2\narm_boost=1\n\n[all]\ndtparam=i2c_arm=on\n',
    'root',
    '755'
  );
  file('/var/log/syslog', 'Dec 13 10:00:01 demo-pi CRON[1234]: (root) CMD (run-parts /etc/cron.hourly)\n', 'root');
  return fs;
}

export interface DemoProfile {
  hostname: string;
  model: string;
  baseTemp: number;
}

/** Simulated boards for the demo fleet (see app/demo-fleet.tsx). */
export const DEMO_PROFILES: Record<string, DemoProfile> = {
  demo: { hostname: 'demo-pi', model: 'Raspberry Pi 5 Model B Rev 1.0', baseTemp: 48 },
  'demo-ha': { hostname: 'homelab', model: 'Raspberry Pi 5 Model B Rev 1.0', baseTemp: 52 },
  'demo-dns': { hostname: 'pihole', model: 'Raspberry Pi 4 Model B Rev 1.5', baseTemp: 44 },
  'demo-cam': { hostname: 'birdcam', model: 'Raspberry Pi Zero 2 W Rev 1.0', baseTemp: 41 },
  'demo-desk': { hostname: 'desk-400', model: 'Raspberry Pi 400 Rev 1.1', baseTemp: 39 },
};

interface DemoService {
  name: string;
  description: string;
  active: boolean;
  enabled: boolean;
}

interface DemoContainer {
  id: string;
  name: string;
  image: string;
  running: boolean;
  paused: boolean;
  ports: string;
  project?: string;
  service?: string;
  health?: 'healthy' | 'unhealthy';
  /** Host PID of the container's main process (for demo `docker top` / cgroups). */
  pid: number;
}

interface DemoProc {
  pid: number;
  ppid: number;
  user: string;
  comm: string;
  args: string;
  rssKb: number;
  /** Average CPU share of one core (0..1) used to accumulate ticks. */
  load: number;
  ticks: number;
  threads: number;
  container?: string;
  unit?: string;
}

export class DemoTransport implements Transport {
  readonly kind = 'demo' as const;
  private fs = buildFs();
  private cpu = { total: 100000, idle: 80000 };
  private cores = [0, 1, 2, 3].map(() => ({ total: 25000, idle: 20000 }));
  private net = { rx: 1_234_567_890, tx: 345_678_901 };
  private temp = 48;
  private bootAt = Date.now() - 1000 * 60 * 60 * 73;
  private gpio: Record<number, { mode: 'ip' | 'op'; level: 0 | 1; pull: 'pu' | 'pd' | 'pn' }> = {};
  private interfaces: Record<string, boolean> = { ssh: true, vnc: false, i2c: true, spi: false, serial: false, onewire: true, rgpio: false };
  private hostname = 'demo-pi';
  private services: DemoService[] = [
    { name: 'ssh', description: 'OpenBSD Secure Shell server', active: true, enabled: true },
    { name: 'docker', description: 'Docker Application Container Engine', active: true, enabled: true },
    { name: 'bluetooth', description: 'Bluetooth service', active: true, enabled: true },
    { name: 'cron', description: 'Regular background program processing daemon', active: true, enabled: true },
    { name: 'NetworkManager', description: 'Network Manager', active: true, enabled: true },
    { name: 'avahi-daemon', description: 'Avahi mDNS/DNS-SD Stack', active: true, enabled: true },
    { name: 'mosquitto', description: 'Mosquitto MQTT Broker', active: true, enabled: true },
    { name: 'tailscaled', description: 'Tailscale node agent', active: true, enabled: true },
    { name: 'nginx', description: 'A high performance web server', active: false, enabled: false },
    { name: 'cups', description: 'CUPS Scheduler', active: false, enabled: false },
    { name: 'wayvnc', description: 'VNC server for wlroots', active: false, enabled: false },
    { name: 'weather-logger', description: 'Weather station logger', active: true, enabled: true },
  ];
  private containers: DemoContainer[] = [
    { id: 'a1b2c3d4e5f6a7b8c9d0', name: 'homeassistant', image: 'ghcr.io/home-assistant/home-assistant:stable', running: true, paused: false, ports: '', project: 'home', service: 'homeassistant', health: 'healthy', pid: 1200 },
    { id: 'b2c3d4e5f6a7b8c9d0e1', name: 'pihole', image: 'pihole/pihole:latest', running: true, paused: false, ports: '0.0.0.0:53->53/tcp, 0.0.0.0:8080->80/tcp', project: 'home', service: 'pihole', health: 'healthy', pid: 1300 },
    { id: 'c3d4e5f6a7b8c9d0e1f2', name: 'portainer', image: 'portainer/portainer-ce:latest', running: true, paused: false, ports: '0.0.0.0:9443->9443/tcp', pid: 1400 },
    { id: 'd4e5f6a7b8c9d0e1f2a3', name: 'grafana', image: 'grafana/grafana-oss:11.2', running: false, paused: false, ports: '', project: 'monitoring', service: 'grafana', pid: 1500 },
    { id: 'e5f6a7b8c9d0e1f2a3b4', name: 'prometheus', image: 'prom/prometheus:latest', running: true, paused: false, ports: '0.0.0.0:9090->9090/tcp', project: 'monitoring', service: 'prometheus', health: 'unhealthy', pid: 1600 },
  ];
  private procs: DemoProc[] = [
    { pid: 1, ppid: 0, user: 'root', comm: 'systemd', args: '/sbin/init splash', rssKb: 11520, load: 0.002, ticks: 9000, threads: 1 },
    { pid: 480, ppid: 1, user: 'root', comm: 'tailscaled', args: '/usr/sbin/tailscaled --state=/var/lib/tailscale/tailscaled.state', rssKb: 51000, load: 0.01, ticks: 20000, threads: 12, unit: 'tailscaled.service' },
    { pid: 520, ppid: 1, user: 'mosquitto', comm: 'mosquitto', args: '/usr/sbin/mosquitto -c /etc/mosquitto/mosquitto.conf', rssKb: 7200, load: 0.003, ticks: 4000, threads: 1, unit: 'mosquitto.service' },
    { pid: 600, ppid: 1, user: 'root', comm: 'NetworkManager', args: '/usr/sbin/NetworkManager --no-daemon', rssKb: 19000, load: 0.002, ticks: 6000, threads: 3, unit: 'NetworkManager.service' },
    { pid: 650, ppid: 1, user: 'root', comm: 'sshd', args: 'sshd: /usr/sbin/sshd -D [listener] 0 of 10-100 startups', rssKb: 9000, load: 0.001, ticks: 800, threads: 1, unit: 'ssh.service' },
    { pid: 700, ppid: 1, user: 'root', comm: 'dockerd', args: '/usr/bin/dockerd -H fd:// --containerd=/run/containerd/containerd.sock', rssKb: 92000, load: 0.02, ticks: 50000, threads: 18, unit: 'docker.service' },
    { pid: 812, ppid: 1, user: 'pi', comm: 'python3', args: 'python3 /home/pi/projects/weather-station/sensor.py', rssKb: 24000, load: 0.04, ticks: 30000, threads: 2, unit: 'weather-logger.service' },
    { pid: 1200, ppid: 700, user: 'root', comm: 'python3', args: 'python3 -m homeassistant --config /config', rssKb: 805000, load: 0.18, ticks: 400000, threads: 40, container: 'a1b2c3d4e5f6a7b8c9d0' },
    { pid: 1210, ppid: 1200, user: 'root', comm: 'go2rtc', args: '/usr/local/bin/go2rtc', rssKb: 38000, load: 0.02, ticks: 20000, threads: 9, container: 'a1b2c3d4e5f6a7b8c9d0' },
    { pid: 1300, ppid: 700, user: 'root', comm: 'pihole-FTL', args: 'pihole-FTL -f', rssKb: 115000, load: 0.03, ticks: 60000, threads: 8, container: 'b2c3d4e5f6a7b8c9d0e1' },
    { pid: 1310, ppid: 1300, user: 'www-data', comm: 'lighttpd', args: 'lighttpd -D -f /etc/lighttpd/lighttpd.conf', rssKb: 12000, load: 0.002, ticks: 1000, threads: 1, container: 'b2c3d4e5f6a7b8c9d0e1' },
    { pid: 1400, ppid: 700, user: 'root', comm: 'portainer', args: '/portainer', rssKb: 66000, load: 0.005, ticks: 9000, threads: 11, container: 'c3d4e5f6a7b8c9d0e1f2' },
    { pid: 1600, ppid: 700, user: 'nobody', comm: 'prometheus', args: '/bin/prometheus --config.file=/etc/prometheus/prometheus.yml', rssKb: 140000, load: 0.06, ticks: 70000, threads: 14, container: 'e5f6a7b8c9d0e1f2a3b4' },
    { pid: 2101, ppid: 650, user: 'pi', comm: 'sshd', args: 'sshd: pi@notty', rssKb: 8000, load: 0.004, ticks: 200, threads: 1, unit: 'ssh.service' },
    { pid: 2300, ppid: 1, user: 'pi', comm: 'node', args: 'node /home/pi/apps/dashboard/server.js', rssKb: 72000, load: 0.08, ticks: 25000, threads: 11 },
  ];
  private jiffies = 4_000_000;
  private alertConfig: string | null = null;
  private alertHistory: string[] = [
    `${Math.floor(Date.now() / 1000) - 86400}|ALERT|temp|High temperature|76.2`,
    `${Math.floor(Date.now() / 1000) - 86000}|RESOLVED|temp|High temperature|61.0`,
  ];
  private crontabs: Record<'user' | 'root', string> = {
    user: '# Edit this file to introduce tasks to be run by cron.\nMAILTO=""\n# pim: Log weather station\n*/5 * * * * /usr/bin/python3 /home/pi/projects/weather-station/sensor.py >> /home/pi/weather.log 2>&1\n# pim: Nightly backup\n30 2 * * * tar -czf /home/pi/backups/home-$(date +\\%F).tgz /home/pi/Documents\n#pim-off# @reboot /home/pi/start-kiosk.sh\n',
    root: '0 4 * * 0 /usr/bin/apt-get update -qq\n',
  };

  constructor(private readonly profile: DemoProfile = DEMO_PROFILES.demo) {
    this.hostname = profile.hostname;
    this.temp = profile.baseTemp;
    [4, 17, 22, 23, 24, 25, 27].forEach((p) => (this.gpio[p] = { mode: 'ip', level: 0, pull: 'pd' }));
    this.gpio[18] = { mode: 'op', level: 1, pull: 'pn' };
  }

  async connect() {
    await sleep(350);
  }

  close() {}

  async download(remotePath: string, localDir: string): Promise<string> {
    await sleep(400);
    throw new Error(`Downloads are not available in demo mode (${baseName(remotePath)} → ${localDir}).`);
  }

  async upload(): Promise<void> {
    await sleep(300);
    throw new Error('Uploads are not available in demo mode.');
  }

  async exec(_command: string, options?: ExecOptions): Promise<string> {
    await sleep(80 + Math.random() * 180);
    const [out, code] = this.respond(options?.tag ?? '', options?.raw ?? '');
    return `${out}\n__PIM_RC=${code}\n`;
  }

  // ---- simulated responses -------------------------------------------------

  private tick() {
    const busy = 2000 + Math.random() * 6000;
    this.cpu = { total: this.cpu.total + 40000, idle: this.cpu.idle + 40000 - busy * 4 };
    this.cores = this.cores.map((c) => {
      const b = Math.random() * 6000;
      return { total: c.total + 10000, idle: c.idle + 10000 - b };
    });
    this.net = { rx: this.net.rx + Math.floor(Math.random() * 400000), tx: this.net.tx + Math.floor(Math.random() * 90000) };
    this.temp = Math.max(40, Math.min(72, this.temp + (Math.random() - 0.5) * 2));
  }

  private respond(tag: string, raw: string): [string, number] {
    const words = shellWords(raw);
    switch (tag) {
      case 'system.info':
        return [
          [
            `hostname=${this.hostname}`,
            `model=${this.profile.model}`,
            'os=Debian GNU/Linux 12 (bookworm)',
            'kernel=6.6.51+rpt-rpi-2712',
            'arch=aarch64',
            'cores=4',
            'serial=10000000d3b7a1c2',
            'revision=d04170',
            'memtotal=8245000',
          ].join('\n'),
          0,
        ];
      case 'system.metrics': {
        this.tick();
        const c = (n: string, s: { total: number; idle: number }) =>
          `${n} ${Math.floor(s.total - s.idle)} 0 0 ${Math.floor(s.idle)} 0 0 0 0 0 0`;
        const memAvail = 5_100_000 + Math.floor(Math.random() * 200000);
        return [
          [
            '@@stat',
            c('cpu', this.cpu),
            ...this.cores.map((s, i) => c(`cpu${i}`, s)),
            '@@load',
            `${(0.3 + Math.random()).toFixed(2)} 0.62 0.55 2/412 9876`,
            '@@mem',
            'MemTotal:        8245000 kB',
            `MemAvailable:    ${memAvail} kB`,
            'SwapTotal:        524284 kB',
            'SwapFree:         498000 kB',
            '@@temp',
            String(Math.round(this.temp * 1000)),
            '@@freq',
            String(1500000 + Math.floor(Math.random() * 9) * 100000),
            '@@throttled',
            'throttled=0x50000',
            '@@volt',
            'volt=0.8700V',
            '@@uptime',
            `${((Date.now() - this.bootAt) / 1000).toFixed(2)} 1000.00`,
            '@@disk',
            '/dev/mmcblk0p2   61252492 18734212  39374040  33% /',
            '@@net',
            `    lo: 1000 10 0 0 0 0 0 0 1000 10 0 0 0 0 0 0`,
            `  eth0: ${this.net.rx} 900000 0 0 0 0 0 0 ${this.net.tx} 400000 0 0 0 0 0 0`,
            '@@ip',
            '192.168.1.42 100.101.102.103 fd7a:115c:a1e0::1',
            '@@procs',
            '214',
          ].join('\n'),
          0,
        ];
      }
      case 'power.reboot':
        this.bootAt = Date.now();
        return ['', 0];
      case 'power.shutdown':
        return ['', 0];

      case 'services.list': {
        const units = this.services
          .map((s) => `${s.name}.service loaded ${s.active ? 'active running' : 'inactive dead'} ${s.description}`)
          .join('\n');
        const files = this.services.map((s) => `${s.name}.service ${s.enabled ? 'enabled' : 'disabled'} enabled`).join('\n');
        return [`${units}\n@@FILES\n${files}`, 0];
      }
      case 'services.start':
      case 'services.stop':
      case 'services.restart':
      case 'services.reload':
      case 'services.enable':
      case 'services.disable': {
        const action = tag.split('.')[1];
        const name = (words[words.length - 1] ?? '').replace(/\.service$/, '');
        const s = this.services.find((x) => x.name === name);
        if (!s) return [`Failed to ${action} ${name}.service: Unit ${name}.service not found.`, 5];
        if (action === 'start' || action === 'restart' || action === 'reload') s.active = true;
        if (action === 'stop') s.active = false;
        if (action === 'enable') (s.enabled = true), (s.active = true);
        if (action === 'disable') (s.enabled = false), (s.active = false);
        return ['', 0];
      }
      case 'services.status': {
        const name = (words[words.length - 1] ?? '').replace(/\.service$/, '');
        const s = this.services.find((x) => x.name === name);
        if (!s) return [`Unit ${name}.service could not be found.`, 4];
        return [
          `● ${s.name}.service - ${s.description}\n     Loaded: loaded (/lib/systemd/system/${s.name}.service; ${s.enabled ? 'enabled' : 'disabled'}; preset: enabled)\n     Active: ${s.active ? 'active (running) since Tue 2024-12-10 08:12:44 GMT; 3 days ago' : 'inactive (dead)'}\n   Main PID: ${s.active ? 812 : '-'}\n      Tasks: ${s.active ? 3 : 0} (limit: 9250)\n     Memory: ${s.active ? '12.4M' : '0B'}\n        CPU: ${s.active ? '1min 3.21s' : '0'}`,
          s.active ? 0 : 3,
        ];
      }
      case 'logs.journal': {
        const unit = words.includes('-u') ? words[words.indexOf('-u') + 1] : '';
        const lines: string[] = [];
        const base = Date.now() - 3600_000;
        const msgs = unit
          ? [`Started ${unit}.`, `${unit}: listening`, `${unit}: client connected`, `${unit}: heartbeat ok`]
          : [
              'systemd[1]: Started Session 42 of User pi.',
              'kernel: brcmfmac: brcmf_cfg80211_set_power_mgmt: power save enabled',
              'sshd[2101]: Accepted publickey for pi from 192.168.1.20 port 51522',
              'CRON[2200]: (root) CMD (command -v debian-sa1 > /dev/null && debian-sa1 1 1)',
              'dockerd[700]: time="2024-12-13T10:00:00Z" level=info msg="Container healthy"',
              'NetworkManager[600]: <info>  [1702460400.1234] dhcp4 (wlan0): state changed new lease',
            ];
        for (let i = 0; i < 60; i++) {
          const t = new Date(base + i * 60_000).toISOString().replace(/\.\d+Z$/, '+0000');
          lines.push(`${t} ${this.hostname} ${msgs[i % msgs.length]}`);
        }
        return [lines.join('\n'), 0];
      }

      case 'docker.ps':
        return [
          this.containers
            .map((c) =>
              JSON.stringify({
                ID: c.id,
                Names: c.name,
                Image: c.image,
                State: c.paused ? 'paused' : c.running ? 'running' : 'exited',
                Status: c.paused ? 'Up 2 days (Paused)' : c.running ? `Up 2 days${c.health ? ` (${c.health})` : ''}` : 'Exited (0) 5 hours ago',
                Ports: c.running ? c.ports : '',
                CreatedAt: '2024-12-01 10:00:00 +0000 UTC',
                Labels: c.project
                  ? `com.docker.compose.project=${c.project},com.docker.compose.service=${c.service},com.docker.compose.project.working_dir=/home/pi/stacks/${c.project}`
                  : 'org.opencontainers.image.vendor=demo',
              })
            )
            .join('\n'),
          0,
        ];
      case 'docker.images':
        return [
          [
            { ID: 'sha256:1a2b', Repository: 'ghcr.io/home-assistant/home-assistant', Tag: 'stable', Size: '1.71GB', CreatedSince: '9 days ago' },
            { ID: 'sha256:2b3c', Repository: 'pihole/pihole', Tag: 'latest', Size: '312MB', CreatedSince: '2 weeks ago' },
            { ID: 'sha256:3c4d', Repository: 'portainer/portainer-ce', Tag: 'latest', Size: '268MB', CreatedSince: '3 weeks ago' },
            { ID: 'sha256:4d5e', Repository: 'grafana/grafana-oss', Tag: '11.2', Size: '451MB', CreatedSince: '2 months ago' },
          ]
            .map((x) => JSON.stringify(x))
            .join('\n'),
          0,
        ];
      case 'docker.stats':
      case 'docker.stats.one': {
        const target = tag === 'docker.stats.one' ? words[words.length - 1] : null;
        return [
          this.containers
            .filter((c) => c.running && !c.paused && (!target || c.id === target || c.name === target))
            .map((c) => {
              const p = this.procs.filter((x) => x.container === c.id);
              const memMiB = p.reduce((a, x) => a + x.rssKb, 0) / 1024 + Math.random() * 20;
              const cpu = p.reduce((a, x) => a + x.load, 0) * 100 * (0.6 + Math.random() * 0.8);
              return JSON.stringify({
                ID: c.id.slice(0, 12),
                Name: c.name,
                CPUPerc: `${cpu.toFixed(2)}%`,
                MemUsage: `${memMiB.toFixed(1)}MiB / 7.86GiB`,
                MemPerc: `${((memMiB / 8048) * 100).toFixed(2)}%`,
                NetIO: `${(12 + this.net.rx / 1e9).toFixed(1)}MB / ${(4 + this.net.tx / 1e9).toFixed(1)}MB`,
                BlockIO: '220MB / 1.1GB',
                PIDs: String(p.reduce((a, x) => a + x.threads, 0)),
              });
            })
            .join('\n'),
          0,
        ];
      }
      case 'docker.top': {
        const id = words[2];
        const c = this.containers.find((x) => x.id === id || x.name === id);
        if (!c || !c.running) return [`Error response from daemon: container ${id} is not running`, 1];
        const rows = this.procs
          .filter((x) => x.container === c.id)
          .map((x) => `${x.pid} ${x.user} ${(x.load * 100 * (0.5 + Math.random())).toFixed(1)} ${x.rssKb} 2-22:01:00 ${x.args}`);
        return [['PID USER %CPU RSS ELAPSED COMMAND', ...rows].join('\n'), 0];
      }
      case 'docker.inspect': {
        const id = words[words.length - 1];
        const c = this.containers.find((x) => x.id === id || x.name === id || x.id.startsWith(id));
        if (!c) return [`Error: No such object: ${id}`, 1];
        return [
          JSON.stringify([
            {
              Name: `/${c.name}`,
              Created: '2024-12-01T10:00:00Z',
              RestartCount: c.health === 'unhealthy' ? 3 : 0,
              State: {
                Status: c.paused ? 'paused' : c.running ? 'running' : 'exited',
                StartedAt: new Date(Date.now() - 2 * 86400_000).toISOString(),
                OOMKilled: false,
                Health: c.health ? { Status: c.health, Log: [{ ExitCode: c.health === 'healthy' ? 0 : 1, Output: c.health === 'healthy' ? 'OK' : 'curl: (7) Failed to connect to localhost port 9090' }] } : undefined,
              },
              Config: { Image: c.image, Env: ['TZ=Europe/London', 'PATH=/usr/local/bin:/usr/bin', 'WEBPASSWORD=supersecret'], Cmd: ['run'], Entrypoint: ['/init'] },
              HostConfig: { RestartPolicy: { Name: 'unless-stopped' }, Memory: c.name === 'prometheus' ? 512 * 1024 * 1024 : 0, NanoCpus: 0 },
              Mounts: [{ Type: 'bind', Source: `/home/pi/stacks/${c.project ?? c.name}/data`, Destination: '/data' }],
              NetworkSettings: { Networks: { bridge: { IPAddress: '172.17.0.' + (2 + this.containers.indexOf(c)) } }, Ports: c.ports ? { '80/tcp': [{ HostIp: '0.0.0.0', HostPort: '8080' }] } : {} },
            },
          ]),
          0,
        ];
      }
      case 'docker.df':
        return [
          [
            { Type: 'Images', TotalCount: '5', Active: '4', Size: '3.18GB', Reclaimable: '451MB (14%)' },
            { Type: 'Containers', TotalCount: String(this.containers.length), Active: String(this.containers.filter((c) => c.running).length), Size: '84MB', Reclaimable: '12MB (14%)' },
            { Type: 'Local Volumes', TotalCount: '6', Active: '5', Size: '1.2GB', Reclaimable: '40MB (3%)' },
            { Type: 'Build Cache', TotalCount: '0', Active: '0', Size: '0B', Reclaimable: '0B' },
          ]
            .map((x) => JSON.stringify(x))
            .join('\n'),
          0,
        ];
      case 'docker.start':
      case 'docker.stop':
      case 'docker.restart':
      case 'docker.pause':
      case 'docker.unpause':
      case 'docker.rm': {
        const ids = words.slice(tag === 'docker.rm' ? 3 : 2);
        const names: string[] = [];
        for (const id of ids) {
          const c = this.containers.find((x) => x.id === id || x.name === id);
          if (!c) return [`Error: No such container: ${id}`, 1];
          if (tag === 'docker.rm') this.containers = this.containers.filter((x) => x !== c);
          if (tag === 'docker.start' || tag === 'docker.restart') (c.running = true), (c.paused = false);
          if (tag === 'docker.stop') (c.running = false), (c.paused = false);
          if (tag === 'docker.pause') c.paused = true;
          if (tag === 'docker.unpause') c.paused = false;
          names.push(c.name);
        }
        return [names.join('\n'), 0];
      }
      case 'docker.logs':
        return [
          Array.from({ length: 40 }, (_, i) => `${new Date(Date.now() - (40 - i) * 30000).toISOString()} INFO [core] tick ${i} - all systems nominal`).join('\n'),
          0,
        ];
      case 'docker.rmi':
      case 'docker.prune':
        return ['Total reclaimed space: 0B', 0];

      case 'proc.sample':
        return [this.procSample(), 0];
      case 'proc.detail': {
        const pid = Number(raw.match(/p=(\d+)/)?.[1]);
        const p = this.procs.find((x) => x.pid === pid);
        if (!p) return [`Process ${pid} no longer exists`, 3];
        this.advanceProcs();
        const children = this.procs.filter((x) => x.ppid === p.pid).map((x) => `${x.pid} ${x.comm}`);
        const cg = p.container ? `0::/system.slice/docker-${p.container}${'0'.repeat(44)}.scope` : p.unit ? `0::/system.slice/${p.unit}` : '0::/user.slice/user-1000.slice/session-2.scope';
        const ports: Record<number, string> = { 650: 'tcp 0.0.0.0:22', 1200: 'tcp 0.0.0.0:8123', 520: 'tcp 0.0.0.0:1883', 1300: 'udp 0.0.0.0:53' };
        return [
          [
            '@@stat', this.statLine(p),
            '@@cmd', p.args,
            '@@status', `VmRSS:\t${p.rssKb} kB`, `VmSize:\t${p.rssKb * 4} kB`, 'VmSwap:\t0 kB', `voluntary_ctxt_switches:\t${p.ticks * 3}`, `nonvoluntary_ctxt_switches:\t${p.ticks >> 4}`,
            '@@cgroup', cg,
            '@@exe', p.args.split(' ')[0].startsWith('/') ? p.args.split(' ')[0] : `/usr/bin/${p.comm}`,
            '@@cwd', p.user === 'pi' ? '/home/pi' : '/',
            '@@fds', String(8 + p.threads * 2), 'ok',
            '@@user', p.user,
            '@@start', 'Tue Dec 10 08:12:44 2024',
            '@@children', ...children,
            '@@ports', ...(ports[p.pid] ? [ports[p.pid]] : []),
            '@@sys', `cpu  ${this.jiffies} 0 0 0 0 0 0 0`, '4', '8245000',
          ].join('\n'),
          0,
        ];
      }
      case 'proc.renice': {
        const p = this.procs.find((x) => x.pid === Number(words[words.length - 1]));
        if (p) (p as DemoProc & { nice?: number }).nice = Number(words[2]);
        return ['', 0];
      }
      case 'proc.kill': {
        const pid = Number(words[2]);
        if (/KILL|TERM/.test(words[1] ?? '')) this.procs = this.procs.filter((x) => x.pid === 1 || x.pid !== pid);
        return ['', 0];
      }

      case 'files.home':
        return ['/home/pi', 0];
      case 'files.list': {
        const dir = words[1] ?? '/';
        const node = this.fs.get(dir);
        if (!node || node.type !== 'd') return [`sh: cd: can't cd to ${dir}`, 2];
        const rows: string[] = [];
        for (const [p, n] of this.fs) {
          if (p === dir || parentPath(p) !== dir) continue;
          const size = n.type === 'd' ? 4096 : (n.content ?? '').length;
          rows.push([n.type, n.type, size, n.mtime, n.mode, n.owner, baseName(p), '->', ''].join('\t'));
        }
        return [rows.join('\n'), 0];
      }
      case 'files.stat': {
        const n = this.fs.get(words[3] ?? '');
        if (!n) return ['stat: cannot stat: No such file or directory', 1];
        return [`${(n.content ?? '').length}\ntext`, 0];
      }
      case 'files.read': {
        const n = this.fs.get(words[2] ?? '');
        if (!n || n.type !== 'f') return ['No such file', 1];
        return [toBase64(n.content ?? ''), 0];
      }
      case 'files.write': {
        if (words[0] === 'mktemp') {
          this.fs.set('/tmp/pim.demo', { type: 'f', content: '', mtime: now, mode: '600', owner: 'pi' });
          return ['/tmp/pim.demo', 0];
        }
        if (words[0] === 'printf') {
          const t = this.fs.get('/tmp/pim.demo');
          if (t) t.content = (t.content ?? '') + (words[2] ?? '');
          return ['', 0];
        }
        if (words[0] === 'base64') {
          const t = this.fs.get('/tmp/pim.demo');
          const target = words[4];
          const prev = this.fs.get(target);
          this.fs.set(target, {
            type: 'f',
            content: fromBase64(t?.content ?? ''),
            mtime: Math.floor(Date.now() / 1000),
            mode: prev?.mode ?? '644',
            owner: prev?.owner ?? 'pi',
          });
          return ['', 0];
        }
        if (words[0] === 'rm') this.fs.delete('/tmp/pim.demo');
        return ['', 0];
      }
      case 'files.mkdir':
        this.fs.set(words[2], { type: 'd', mtime: Math.floor(Date.now() / 1000), mode: '755', owner: 'pi' });
        return ['', 0];
      case 'files.touch': {
        const target = words[words.length - 1];
        if (this.fs.has(target)) return ['Already exists', 1];
        this.fs.set(target, { type: 'f', content: '', mtime: Math.floor(Date.now() / 1000), mode: '644', owner: 'pi' });
        return ['', 0];
      }
      case 'files.mv':
      case 'files.cp': {
        const [from, to] = words.slice(-2);
        for (const [p, n] of [...this.fs]) {
          if (p === from || p.startsWith(`${from}/`)) {
            this.fs.set(to + p.slice(from.length), { ...n });
            if (tag === 'files.mv') this.fs.delete(p);
          }
        }
        return ['', 0];
      }
      case 'files.rm': {
        const target = words[words.length - 1];
        for (const p of [...this.fs.keys()]) if (p === target || p.startsWith(`${target}/`)) this.fs.delete(p);
        return ['', 0];
      }
      case 'files.chmod': {
        const n = this.fs.get(words[2]);
        if (n) n.mode = words[1].replace(/^0/, '');
        return ['', 0];
      }
      case 'files.search':
        return ['', 0];
      case 'files.du':
        return ['1.2M', 0];
      case 'files.tar':
      case 'files.extract':
        return ['Archives are simulated in demo mode', 0];

      case 'gpio.detect':
        return ['pinctrl', 0];
      case 'gpio.read': {
        const lines: string[] = [];
        for (let i = 0; i <= 27; i++) {
          const g = this.gpio[i];
          if (g) lines.push(` ${i}: ${g.mode} ${g.mode === 'op' ? (g.level ? 'dh ' : 'dl ') : ''}${g.pull} | ${g.level ? 'hi' : 'lo'} // GPIO${i} = ${g.mode === 'op' ? 'output' : 'input'}`);
          else if (i === 2 || i === 3) lines.push(` ${i}: a3    pu | hi // GPIO${i} = ${i === 2 ? 'SDA1' : 'SCL1'}`);
          else if (i === 14 || i === 15) lines.push(` ${i}: a4    pn | hi // GPIO${i} = ${i === 14 ? 'TXD0' : 'RXD0'}`);
          else lines.push(` ${i}: no    pd | lo // GPIO${i} = none`);
        }
        return [lines.join('\n'), 0];
      }
      case 'gpio.set': {
        const pin = Number(words[2]);
        const mode = words[3] as 'ip' | 'op';
        const arg = words[4];
        const g = this.gpio[pin] ?? { mode: 'ip', level: 0, pull: 'pn' };
        g.mode = mode;
        if (mode === 'op') g.level = arg === 'dh' ? 1 : 0;
        else {
          g.pull = arg as 'pu' | 'pd' | 'pn';
          g.level = arg === 'pu' ? 1 : 0;
        }
        this.gpio[pin] = g;
        return ['', 0];
      }

      case 'apt.upgradable':
        return [
          'Listing...\nopenssl/stable-security 3.0.15-1~deb12u1 arm64 [upgradable from: 3.0.14-1~deb12u2]\nlibssl3/stable-security 3.0.15-1~deb12u1 arm64 [upgradable from: 3.0.14-1~deb12u2]\nraspi-firmware/stable 1:1.20241126-1 all [upgradable from: 1:1.20241008-1]\nchromium/stable 131.0.6778.85-1~deb12u1 arm64 [upgradable from: 130.0.6723.116-1~deb12u1]',
          0,
        ];
      case 'apt.search':
        return ['1|htop - interactive processes viewer\n0|btop - Modern and colorful command line resource monitor\n0|glances - Curses-based monitoring tool', 0];
      case 'apt.rebootRequired':
        return ['no', 0];

      case 'net.ifaces':
        return [
          JSON.stringify([
            { ifname: 'lo', operstate: 'UNKNOWN', address: '00:00:00:00:00:00', addr_info: [{ family: 'inet', local: '127.0.0.1', prefixlen: 8 }] },
            {
              ifname: 'eth0',
              operstate: 'UP',
              address: 'd8:3a:dd:12:34:56',
              addr_info: [
                { family: 'inet', local: '192.168.1.42', prefixlen: 24 },
                { family: 'inet6', local: 'fe80::da3a:ddff:fe12:3456', prefixlen: 64 },
              ],
              stats64: { rx: { bytes: this.net.rx }, tx: { bytes: this.net.tx } },
            },
            { ifname: 'wlan0', operstate: 'UP', address: 'd8:3a:dd:12:34:57', addr_info: [{ family: 'inet', local: '192.168.1.43', prefixlen: 24 }], stats64: { rx: { bytes: 98765432 }, tx: { bytes: 1234567 } } },
            { ifname: 'tailscale0', operstate: 'UNKNOWN', address: '', addr_info: [{ family: 'inet', local: '100.101.102.103', prefixlen: 32 }] },
          ]),
          0,
        ];
      case 'net.summary':
        return ['gw=192.168.1.1\ndns=192.168.1.1 1.1.1.1 ', 0];
      case 'net.wifi':
        return ['ssid=HomeLab-5G\nsignal=-52\nfreq=5.18 GHz', 0];
      case 'net.scan':
        return ['*:HomeLab-5G:82:WPA2\n :HomeLab:74:WPA2\n :Neighbour\\:Net:41:WPA1 WPA2\n :CoffeeShop:20:', 0];
      case 'net.connect':
        return ['Device wlan0 successfully activated.', 0];
      case 'net.ping':
        return [
          `PING ${words[words.length - 1]} (1.1.1.1) 56(84) bytes of data.\n64 bytes from 1.1.1.1: icmp_seq=1 ttl=57 time=12.1 ms\n64 bytes from 1.1.1.1: icmp_seq=2 ttl=57 time=11.8 ms\n64 bytes from 1.1.1.1: icmp_seq=3 ttl=57 time=12.4 ms\n64 bytes from 1.1.1.1: icmp_seq=4 ttl=57 time=11.9 ms\n\n--- ping statistics ---\n4 packets transmitted, 4 received, 0% packet loss, time 3004ms\nrtt min/avg/max/mdev = 11.8/12.05/12.4/0.23 ms`,
          0,
        ];
      case 'net.ports':
        return [
          'tcp   LISTEN 0 128 0.0.0.0:22 0.0.0.0:* users:(("sshd",pid=650,fd=3))\ntcp   LISTEN 0 4096 0.0.0.0:8123 0.0.0.0:* users:(("python3",pid=1200,fd=8))\ntcp   LISTEN 0 100 0.0.0.0:1883 0.0.0.0:* users:(("mosquitto",pid=520,fd=5))\nudp   UNCONN 0 0 0.0.0.0:53 0.0.0.0:* users:(("pihole-FTL",pid=1300,fd=4))',
          0,
        ];

      case 'cron.read.user':
      case 'cron.read.root': {
        const scope = tag.endsWith('root') ? 'root' : 'user';
        return this.crontabs[scope] ? [this.crontabs[scope].replace(/\n$/, ''), 0] : [`no crontab for ${scope === 'root' ? 'root' : 'pi'}`, 1];
      }
      case 'cron.write.user':
      case 'cron.write.root': {
        const b64 = words[2] ?? '';
        this.crontabs[tag.endsWith('root') ? 'root' : 'user'] = fromBase64(b64);
        return ['', 0];
      }
      case 'cron.service':
        return ['active', 0];
      case 'cron.system':
        return [
          '@@/etc/crontab\nSHELL=/bin/sh\n17 *\t* * *\troot\tcd / && run-parts --report /etc/cron.hourly\n25 6\t* * *\troot\ttest -x /usr/sbin/anacron || run-parts --report /etc/cron.daily\n@@/etc/cron.d/e2scrub_all\n30 3 * * 0 root test -e /run/systemd/system || SERVICE_MODE=1 /usr/lib/x86_64-linux-gnu/e2fsprogs/e2scrub_all_cron',
          0,
        ];
      case 'cron.timers':
        return [
          [
            'Id=apt-daily.timer\nUnit=apt-daily.service\nDescription=Daily apt download activities\nNextElapseUSecRealtime=Sun 2024-12-15 06:12:01 GMT\nLastTriggerUSec=Sat 2024-12-14 06:40:11 GMT\nActiveState=active',
            'Id=logrotate.timer\nUnit=logrotate.service\nDescription=Daily rotation of log files\nNextElapseUSecRealtime=Sun 2024-12-15 00:00:00 GMT\nLastTriggerUSec=Sat 2024-12-14 00:00:00 GMT\nActiveState=active',
            'Id=fstrim.timer\nUnit=fstrim.service\nDescription=Discard unused filesystem blocks once a week\nNextElapseUSecRealtime=Mon 2024-12-16 00:41:09 GMT\nLastTriggerUSec=Mon 2024-12-09 00:12:44 GMT\nActiveState=active',
          ].join('\n\n'),
          0,
        ];

      case 'alerts.status': {
        const installed = this.crontabs.user.includes('pi-manager/alerts.sh');
        const now = Math.floor(Date.now() / 1000);
        let rules: { id: string; metric: string; threshold: number; enabled: boolean }[] = [];
        try {
          rules = this.alertConfig ? JSON.parse(this.alertConfig).rules : [];
        } catch {}
        const values: Record<string, number> = { temperature: Number(this.temp.toFixed(1)), cpu: 23.4, memory: 37.8, disk: 33, swap: 5, load: 0.6 };
        const fired = installed ? rules.filter((r) => r.enabled && values[r.metric] > r.threshold) : [];
        return [
          [
            '@@cron', installed ? '1' : '0',
            '@@script', this.alertConfig ? 'yes' : 'no',
            '@@curl', 'yes',
            '@@last', installed ? String(now - 20) : '',
            '@@fired', ...fired.map((r) => `${r.id}|${now - 300}|${values[r.metric]}`),
            '@@values', ...(installed ? rules.map((r) => `${r.id}=${values[r.metric]}`) : []),
            '@@history', ...this.alertHistory,
            '@@config', this.alertConfig ? toBase64(this.alertConfig) : '',
          ].join('\n'),
          0,
        ];
      }
      case 'alerts.write': {
        const m = raw.match(/printf %s (\S+) \| base64 -d > "([^"]+)"/);
        if (m && m[2].endsWith('.json')) this.alertConfig = fromBase64(shellWords(m[1])[0] ?? '');
        return ['', 0];
      }
      case 'alerts.test':
        this.alertHistory.push(`${Math.floor(Date.now() / 1000)}|TEST|test|Test notification|`);
        return ['Test notification sent. (Demo mode: nothing was actually delivered.)', 0];
      case 'alerts.run':
        return ['', 0];
      case 'alerts.clear':
        this.alertHistory = [];
        return ['', 0];

      case 'config.has':
        return ['yes', 0];
      case 'config.interfaces':
        return [Object.entries(this.interfaces).map(([k, v]) => `${k}=${v ? 0 : 1}`).join('\n'), 0];
      case 'config.set': {
        const map: Record<string, string> = { do_ssh: 'ssh', do_vnc: 'vnc', do_i2c: 'i2c', do_spi: 'spi', do_serial_hw: 'serial', do_onewire: 'onewire', do_rgpio: 'rgpio' };
        const id = map[words[2]];
        if (id) this.interfaces[id] = words[3] === '0';
        return ['', 0];
      }
      case 'config.hostname':
        this.hostname = words[3] ?? this.hostname;
        return ['', 0];
      case 'config.tz':
        return ['Europe/London', 0];
      case 'config.tz.set':
        return ['', 0];
      case 'config.bootpath':
        return ['/boot/firmware/config.txt', 0];
      case 'keys.install':
        return ['', 0];

      case 'snippet.run':
      default:
        return [this.fakeCommand(raw), 0];
    }
  }

  /** Advance simulated time: total jiffies for 4 cores and per-process ticks. */
  private advanceProcs() {
    const dt = 250; // jiffies per core since last sample (~2.5s at 100 Hz)
    this.jiffies += dt * 4;
    for (const p of this.procs) {
      const burst = Math.random() < 0.1 ? 3 : 1;
      p.ticks += Math.round(dt * p.load * burst * (0.5 + Math.random()));
    }
  }

  private statLine(p: DemoProc): string {
    const nice = (p as DemoProc & { nice?: number }).nice ?? 0;
    const state = p.load > 0.1 && Math.random() < 0.5 ? 'R' : 'S';
    // pid (comm) state ppid pgrp session tty tpgid flags minflt cminflt majflt cmajflt utime stime cutime cstime priority nice threads itreal starttime
    const ut = Math.floor(p.ticks * 0.8);
    return `${p.pid} (${p.comm}) ${state} ${p.ppid} ${p.pid} ${p.pid} 0 -1 4194560 100 0 0 0 ${ut} ${p.ticks - ut} 0 0 20 ${nice} ${p.threads} 0 1000 0`;
  }

  private procSample(): string {
    this.advanceProcs();
    const ps = this.procs.map((p) => `${p.pid} ${p.ppid} ${p.user.padEnd(10)} ${p.rssKb} 3-01:12:44 ${(p.load * 100).toFixed(1)} ${p.args}`);
    return ['@@stat', `cpu  ${this.jiffies} 0 0 0 0 0 0 0`, '@@ncpu', '4', '@@mem', '8245000', '@@ps', ...ps, '@@pstat', ...this.procs.map((p) => this.statLine(p))].join('\n');
  }

  private fakeCommand(cmd: string): string {
    const c = cmd.trim();
    if (/^vcgencmd measure_temp/.test(c)) return `temp=${this.temp.toFixed(1)}'C`;
    if (/^vcgencmd get_throttled/.test(c)) return 'throttled=0x50000';
    if (/^df/.test(c))
      return 'Filesystem      Size  Used Avail Use% Mounted on\n/dev/mmcblk0p2   59G   18G   38G  33% /\n/dev/mmcblk0p1  510M   76M  435M  15% /boot/firmware';
    if (/^free/.test(c)) return '               total        used        free      shared  buff/cache   available\nMem:           7.9Gi       2.8Gi       2.1Gi       120Mi       3.0Gi       5.0Gi\nSwap:          511Mi        25Mi       486Mi';
    if (/^uname/.test(c)) return 'Linux demo-pi 6.6.51+rpt-rpi-2712 #1 SMP PREEMPT Debian 1:6.6.51-1+rpt3 aarch64 GNU/Linux';
    if (/^uptime/.test(c)) return ' 10:42:01 up 3 days,  1:12,  1 user,  load average: 0.42, 0.62, 0.55';
    if (/^lsusb/.test(c)) return 'Bus 001 Device 001: ID 1d6b:0002 Linux Foundation 2.0 root hub\nBus 003 Device 002: ID 0bda:9210 Realtek Semiconductor Corp. RTL9210 M.2 NVME Bridge';
    if (/^whoami/.test(c)) return 'pi';
    if (/^hostname/.test(c)) return this.hostname;
    if (/^(ls|ll)\b/.test(c)) return 'Documents  docker-compose.yml  notes.txt  projects';
    if (/^date/.test(c)) return new Date().toString();
    if (/^echo /.test(c)) return c.slice(5).replace(/^['"]|['"]$/g, '');
    return `(demo) simulated output for: ${c}`;
  }

  // ---- interactive shell -------------------------------------------------

  async openShell(options?: ExecOptions): Promise<ShellSession> {
    await sleep(300);
    const listeners = new Set<(chunk: string) => void>();
    const emit = (s: string) => listeners.forEach((l) => l(s));
    let line = '';
    let closed = false;
    const prompt = () => `\x1b[1;32mpi@${this.hostname}\x1b[0m:\x1b[1;34m~ $\x1b[0m `;
    const streamed = !!options?.tag;

    if (!streamed) {
      setTimeout(() => {
        emit(
          `Linux ${this.hostname} 6.6.51+rpt-rpi-2712 #1 SMP PREEMPT Debian aarch64\r\n\r\n\x1b[33mThis is a simulated Raspberry Pi (demo mode).\x1b[0m\r\nTry: uname -a, uptime, df -h, free -h, vcgencmd measure_temp\r\n\r\n${prompt()}`
        );
      }, 50);
    }

    const runStream = async (script: string) => {
      emit('__PIM_START\r\n');
      const fake = [
        'Hit:1 http://deb.debian.org/debian bookworm InRelease',
        'Get:2 http://archive.raspberrypi.com/debian bookworm InRelease [39.0 kB]',
        'Reading package lists... Done',
        'Building dependency tree... Done',
        'Calculating upgrade... Done',
        'The following packages will be upgraded:',
        '  libssl3 openssl raspi-firmware',
        '3 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.',
        'Setting up openssl (3.0.15-1~deb12u1) ...',
        'Processing triggers for man-db (2.11.2-2) ...',
      ];
      const lines = /apt-get|apt /.test(script) ? fake : [`(demo) ${options?.raw ?? 'command'}`, 'done.'];
      for (const l of lines) {
        if (closed) return;
        await sleep(250 + Math.random() * 300);
        emit(`${l}\r\n`);
      }
      await sleep(200);
      emit('\r\n__PIM_DONE=0\r\n');
    };

    return {
      write: async (data) => {
        if (closed) return;
        if (data.includes("printf '__PIM_%s")) {
          runStream(data);
          return;
        }
        for (const ch of data) {
          if (ch === '\r' || ch === '\n') {
            emit('\r\n');
            const cmd = line.trim();
            line = '';
            if (cmd === 'exit') {
              emit('logout\r\n');
              return;
            }
            if (cmd === 'clear') emit('\x1b[2J\x1b[H');
            else if (cmd) emit(this.fakeCommand(cmd).replace(/\n/g, '\r\n') + '\r\n');
            emit(prompt());
          } else if (ch === '\x7f' || ch === '\b') {
            if (line.length) {
              line = line.slice(0, -1);
              emit('\b \b');
            }
          } else if (ch === '\x03') {
            line = '';
            emit(`^C\r\n${prompt()}`);
          } else if (ch >= ' ') {
            line += ch;
            emit(ch);
          }
        }
      },
      onData(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      close() {
        closed = true;
        listeners.clear();
      },
    };
  }
}
