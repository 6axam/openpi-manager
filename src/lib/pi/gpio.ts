import type { Connection } from '../ssh/connection';

export type HeaderPin =
  | { physical: number; kind: 'power'; label: '3V3' | '5V' }
  | { physical: number; kind: 'ground'; label: 'GND' }
  | { physical: number; kind: 'gpio'; bcm: number; label: string; alt?: string };

const G = (physical: number, bcm: number, alt?: string): HeaderPin => ({ physical, kind: 'gpio', bcm, label: `GPIO${bcm}`, alt });
const P = (physical: number, label: '3V3' | '5V'): HeaderPin => ({ physical, kind: 'power', label });
const GND = (physical: number): HeaderPin => ({ physical, kind: 'ground', label: 'GND' });

/** Standard 40-pin header shared by Pi 1 B+ through Pi 5, Zero and 400. */
export const HEADER: HeaderPin[] = [
  P(1, '3V3'), P(2, '5V'),
  G(3, 2, 'SDA'), P(4, '5V'),
  G(5, 3, 'SCL'), GND(6),
  G(7, 4, 'GPCLK0'), G(8, 14, 'TXD'),
  GND(9), G(10, 15, 'RXD'),
  G(11, 17), G(12, 18, 'PWM0'),
  G(13, 27), GND(14),
  G(15, 22), G(16, 23),
  P(17, '3V3'), G(18, 24),
  G(19, 10, 'MOSI'), GND(20),
  G(21, 9, 'MISO'), G(22, 25),
  G(23, 11, 'SCLK'), G(24, 8, 'CE0'),
  GND(25), G(26, 7, 'CE1'),
  G(27, 0, 'ID_SD'), G(28, 1, 'ID_SC'),
  G(29, 5), GND(30),
  G(31, 6), G(32, 12, 'PWM0'),
  G(33, 13, 'PWM1'), GND(34),
  G(35, 19, 'PCM_FS'), G(36, 16),
  G(37, 26), G(38, 20, 'PCM_DIN'),
  GND(39), G(40, 21, 'PCM_DOUT'),
];

export interface PinState {
  bcm: number;
  /** 'none' = not configured (Pi 5 pinctrl reports fsel "no" and level "--"). */
  mode: 'input' | 'output' | 'alt' | 'none';
  /** Raw function name, e.g. "input", "output", "SDA1", "a0". */
  func: string;
  level: 0 | 1;
  pull: 'up' | 'down' | 'none' | '';
}

export type GpioTool = 'pinctrl' | 'raspi-gpio';

export function parsePinctrl(out: string): Record<number, PinState> {
  const map: Record<number, PinState> = {};
  for (const line of out.split('\n')) {
    // " 17: op dh pd | hi // GPIO17 = output"   (Pi 5: " 2: no    pu | -- // GPIO2 = none")
    const m = line.match(/^\s*(\d+):\s+(\S+)(.*?)\|\s*(hi|lo|--)\s*\/\/\s*\S+\s*=\s*(\S+)/);
    if (!m) continue;
    const fsel = m[2];
    const flags = m[3];
    map[Number(m[1])] = {
      bcm: Number(m[1]),
      mode: fsel === 'ip' ? 'input' : fsel === 'op' ? 'output' : fsel === 'no' ? 'none' : 'alt',
      func: m[5],
      level: m[4] === 'hi' ? 1 : 0,
      pull: /\bpu\b/.test(flags) ? 'up' : /\bpd\b/.test(flags) ? 'down' : /\bpn\b/.test(flags) ? 'none' : '',
    };
  }
  return map;
}

export function parseRaspiGpio(out: string): Record<number, PinState> {
  const map: Record<number, PinState> = {};
  for (const line of out.split('\n')) {
    // "GPIO 17: level=0 fsel=0 func=INPUT pull=DOWN"
    const m = line.match(/GPIO\s+(\d+):\s+level=(\d).*?func=(\S+)(?:.*?pull=(\S+))?/);
    if (!m) continue;
    const func = m[3];
    map[Number(m[1])] = {
      bcm: Number(m[1]),
      mode: func === 'INPUT' ? 'input' : func === 'OUTPUT' ? 'output' : 'alt',
      func: func.toLowerCase(),
      level: m[2] === '1' ? 1 : 0,
      pull: m[4] === 'UP' ? 'up' : m[4] === 'DOWN' ? 'down' : m[4] === 'NONE' ? 'none' : '',
    };
  }
  return map;
}

export async function detectGpioTool(conn: Connection): Promise<GpioTool | null> {
  const out = await conn.text('command -v pinctrl >/dev/null && echo pinctrl || (command -v raspi-gpio >/dev/null && echo raspi-gpio) || true', {
    tag: 'gpio.detect',
  });
  return out === 'pinctrl' || out === 'raspi-gpio' ? out : null;
}

export async function readPins(conn: Connection, tool: GpioTool): Promise<Record<number, PinState>> {
  const cmd = tool === 'pinctrl' ? 'pinctrl get 0-27' : 'raspi-gpio get 0-27';
  let r = await conn.run(cmd, { check: false, tag: 'gpio.read' });
  if (r.code !== 0) r = await conn.run(cmd, { sudo: true, tag: 'gpio.read' });
  return tool === 'pinctrl' ? parsePinctrl(r.output) : parseRaspiGpio(r.output);
}

export type PinCommand = 'out-high' | 'out-low' | 'in-pull-up' | 'in-pull-down' | 'in-no-pull';

const ARGS: Record<PinCommand, string> = {
  'out-high': 'op dh',
  'out-low': 'op dl',
  'in-pull-up': 'ip pu',
  'in-pull-down': 'ip pd',
  'in-no-pull': 'ip pn',
};

export async function setPin(conn: Connection, tool: GpioTool, bcm: number, command: PinCommand) {
  if (!Number.isInteger(bcm) || bcm < 0 || bcm > 27) throw new Error('Invalid pin');
  const cmd = `${tool} set ${bcm} ${ARGS[command]}`;
  const r = await conn.run(cmd, { check: false, tag: 'gpio.set' });
  if (r.code !== 0) await conn.run(cmd, { sudo: true, tag: 'gpio.set' });
}
