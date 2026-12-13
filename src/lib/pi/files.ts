import { fromBase64, joinPath, q, toBase64 } from '../shell';
import type { Connection } from '../ssh/connection';

export interface FileEntry {
  name: string;
  path: string;
  type: 'dir' | 'file' | 'link' | 'other';
  /** For symlinks: whether the target is a directory. */
  isDirLike: boolean;
  size: number;
  mtime: number;
  mode: string;
  owner: string;
  linkTarget?: string;
}

export function parseListing(dir: string, out: string): FileEntry[] {
  const entries: FileEntry[] = [];
  for (const line of out.split('\n')) {
    const parts = line.split('\t');
    if (parts.length < 7) continue;
    const [y, Y, size, mtime, mode, owner, ...rest] = parts;
    // "name\t->\ttarget" — the trailing tab may be trimmed away on the last line.
    const [name, linkTarget] = rest.join('\t').split(/\t->(?:\t|$)/);
    if (!name) continue;
    const type = y === 'd' ? 'dir' : y === 'f' ? 'file' : y === 'l' ? 'link' : 'other';
    entries.push({
      name,
      path: joinPath(dir, name),
      type,
      isDirLike: type === 'dir' || (type === 'link' && Y === 'd'),
      size: Number(size) || 0,
      mtime: Math.floor(Number(mtime) || 0) * 1000,
      mode,
      owner,
      linkTarget: linkTarget || undefined,
    });
  }
  return entries;
}

export function sortEntries(entries: FileEntry[], showHidden: boolean): FileEntry[] {
  return entries
    .filter((e) => showHidden || !e.name.startsWith('.'))
    .sort((a, b) => (a.isDirLike === b.isDirLike ? a.name.localeCompare(b.name) : a.isDirLike ? -1 : 1));
}

export async function homeDir(conn: Connection): Promise<string> {
  return (await conn.text('printf %s "$HOME"', { tag: 'files.home' })) || '/';
}

export async function listDir(conn: Connection, dir: string, sudo = false): Promise<FileEntry[]> {
  const out = await conn.text(
    `cd ${q(dir)} && find . -mindepth 1 -maxdepth 1 -printf '%y\\t%Y\\t%s\\t%T@\\t%m\\t%u\\t%f\\t->\\t%l\\n'`,
    { tag: 'files.list', sudo }
  );
  return parseListing(dir, out);
}

export const MAX_EDIT_BYTES = 1024 * 1024;

export async function readTextFile(conn: Connection, path: string, sudo = false): Promise<string> {
  const info = await conn.text(`stat -c %s ${q(path)} && (grep -Iq . ${q(path)} || [ ! -s ${q(path)} ] && echo text || echo binary)`, {
    tag: 'files.stat',
    sudo,
  });
  const [size, kind] = info.split('\n');
  if (Number(size) > MAX_EDIT_BYTES) throw new Error('File is larger than 1 MB — download it instead.');
  if (kind?.trim() === 'binary') throw new Error('This looks like a binary file — download it instead.');
  // base64 keeps the exact bytes (line endings, trailing newlines) across the SSH layer.
  const out = (await conn.run(`base64 -w0 ${q(path)}`, { tag: 'files.read', sudo })).output;
  return fromBase64(out.trim());
}

/** Write text via base64 chunks (avoids quoting issues and command-length limits). */
export async function writeTextFile(conn: Connection, path: string, content: string, sudo = false): Promise<void> {
  const b64 = toBase64(content);
  const tmp = await conn.text('mktemp /tmp/pim.XXXXXX', { tag: 'files.write' });
  try {
    const CHUNK = 60000;
    for (let i = 0; i < b64.length || i === 0; i += CHUNK) {
      await conn.run(`printf %s ${q(b64.slice(i, i + CHUNK))} >> ${q(tmp)}`, { tag: 'files.write' });
      if (b64.length === 0) break;
    }
    // Writing with > keeps the target's owner and permissions.
    await conn.run(`base64 -d ${q(tmp)} > ${q(path)}`, { tag: 'files.write', sudo });
  } finally {
    await conn.run(`rm -f ${q(tmp)}`, { check: false, tag: 'files.write' });
  }
}

export async function makeDir(conn: Connection, path: string, sudo = false) {
  await conn.run(`mkdir -p ${q(path)}`, { tag: 'files.mkdir', sudo });
}

export async function createFile(conn: Connection, path: string, sudo = false) {
  await conn.run(`[ -e ${q(path)} ] && { echo 'Already exists'; exit 1; }; : > ${q(path)}`, { tag: 'files.touch', sudo });
}

export async function renamePath(conn: Connection, from: string, to: string, sudo = false) {
  await conn.run(`mv -n ${q(from)} ${q(to)}`, { tag: 'files.mv', sudo });
}

export async function copyPath(conn: Connection, from: string, to: string, sudo = false) {
  await conn.run(`cp -a ${q(from)} ${q(to)}`, { tag: 'files.cp', sudo, timeoutMs: 120000 });
}

export async function deletePath(conn: Connection, path: string, sudo = false) {
  if (path === '/' || path.trim() === '') throw new Error('Refusing to delete /');
  await conn.run(`rm -rf -- ${q(path)}`, { tag: 'files.rm', sudo, timeoutMs: 120000 });
}

export async function chmodPath(conn: Connection, path: string, mode: string, sudo = false) {
  if (!/^[0-7]{3,4}$/.test(mode)) throw new Error('Mode must be octal, e.g. 644 or 0755');
  await conn.run(`chmod ${mode} ${q(path)}`, { tag: 'files.chmod', sudo });
}

export async function archivePath(conn: Connection, path: string): Promise<string> {
  const target = `${path.replace(/\/+$/, '')}.tar.gz`;
  await conn.run(`cd ${q(path.replace(/\/[^/]*\/?$/, '') || '/')} && tar -czf ${q(target)} ${q(path.replace(/\/+$/, '').split('/').pop()!)}`, {
    tag: 'files.tar',
    timeoutMs: 300000,
  });
  return target;
}

export async function extractArchive(conn: Connection, path: string) {
  const dir = path.replace(/\/[^/]*$/, '') || '/';
  const cmd = /\.zip$/i.test(path) ? `unzip -o ${q(path)} -d ${q(dir)}` : `tar -xf ${q(path)} -C ${q(dir)}`;
  await conn.run(cmd, { tag: 'files.extract', timeoutMs: 300000 });
}

export async function searchFiles(conn: Connection, dir: string, query: string): Promise<FileEntry[]> {
  const out = await conn.text(
    `cd ${q(dir)} && find . -iname ${q(`*${query}*`)} -not -path '*/.*' -printf '%y\\t%Y\\t%s\\t%T@\\t%m\\t%u\\t%P\\t->\\t%l\\n' 2>/dev/null | head -n 200`,
    { tag: 'files.search', timeoutMs: 60000, check: false }
  );
  return parseListing(dir, out);
}

export async function diskUsage(conn: Connection, path: string): Promise<string> {
  return conn.text(`du -sh ${q(path)} 2>/dev/null | cut -f1`, { tag: 'files.du', timeoutMs: 120000, check: false });
}
